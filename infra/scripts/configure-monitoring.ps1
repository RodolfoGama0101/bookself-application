[CmdletBinding()]
param(
    [Parameter(Mandatory)]
    [ValidatePattern('^[a-z][a-z0-9-]{4,28}[a-z0-9]$')]
    [string]$ProjectId,

    [Parameter(Mandatory)]
    [ValidatePattern('^projects/[^/]+/notificationChannels/\d+$')]
    [string]$NotificationChannel,

    [ValidatePattern('^[a-z][a-z0-9-]*$')]
    [string]$Service = 'bookself-api',

    [string]$UptimeHost,

    [ValidatePattern('^[A-Fa-f0-9]{6}(?:-[A-Fa-f0-9]{6}){2}$')]
    [string]$BillingAccount,

    [ValidatePattern('^\d+(?:\.\d{1,2})?[A-Z]{3}$')]
    [string]$BudgetAmount,

    [switch]$Apply
)

$ErrorActionPreference = 'Stop'
if ([bool]$BillingAccount -ne [bool]$BudgetAmount) {
    throw 'Provide BillingAccount and BudgetAmount together.'
}
if ($NotificationChannel.Split('/')[1] -ne $ProjectId) {
    throw 'Use a notification channel from the selected project.'
}
$serviceFilter = 'resource.type="cloud_run_revision" AND resource.labels.service_name="' + $Service + '"'
$firestoreFilter = 'resource.type="firestore_instance"'

function New-BookselfPolicy {
    param(
        [string]$Name,
        [string]$Filter,
        [double]$Threshold,
        [string]$Aligner,
        [string]$AlignmentPeriod,
        [string]$RetestWindow,
        [string]$Reducer
    )

    $aggregation = @{ alignmentPeriod = $AlignmentPeriod; perSeriesAligner = $Aligner }
    if ($Reducer) {
        $aggregation.crossSeriesReducer = $Reducer
    }
    return @{
        displayName = "Bookself - $Name"
        combiner = 'OR'
        enabled = $true
        userLabels = @{ service = 'bookself'; managed_by = 'bookself_monitoring' }
        conditions = @(@{
            displayName = $Name
            conditionThreshold = @{
                filter = $Filter
                aggregations = @($aggregation)
                comparison = 'COMPARISON_GT'
                thresholdValue = $Threshold
                duration = $RetestWindow
                trigger = @{ count = 1 }
            }
        })
        notificationChannels = @($NotificationChannel)
    }
}

$policies = @(
    New-BookselfPolicy 'Cloud Run 5xx' ('metric.type="run.googleapis.com/request_count" AND metric.labels.response_code_class="5xx" AND ' + $serviceFilter) 5 'ALIGN_SUM' '300s' '0s' 'REDUCE_SUM'
    New-BookselfPolicy 'Cloud Run p95' ('metric.type="run.googleapis.com/request_latencies" AND ' + $serviceFilter) 1000 'ALIGN_PERCENTILE_95' '60s' '300s' 'REDUCE_MAX'
    foreach ($quota in @(
        @{Name = 'reads'; Metric = 'read_count'; Limit = 50000},
        @{Name = 'writes'; Metric = 'write_count'; Limit = 20000},
        @{Name = 'deletes'; Metric = 'delete_count'; Limit = 20000}
    )) {
        $filter = 'metric.type="firestore.googleapis.com/document/' + $quota.Metric + '" AND ' + $firestoreFilter
        foreach ($percentage in @(80, 100)) {
            $threshold = [int]($quota.Limit * $percentage / 100) - 1
            New-BookselfPolicy "Firestore $($quota.Name) $percentage percent per 24h" $filter $threshold 'ALIGN_SUM' '86400s' '0s' 'REDUCE_SUM'
        }
    }
)

if (!$Apply) {
    @{ project = $ProjectId; policies = $policies; budget = $BudgetAmount } | ConvertTo-Json -Depth 10
    return
}

function Invoke-Gcloud {
    param([string[]]$Arguments)
    $result = & gcloud @Arguments
    if ($LASTEXITCODE -ne 0) {
        throw "gcloud failed with exit code $LASTEXITCODE."
    }
    return $result
}

$remote = Invoke-Gcloud @('monitoring','policies','list',"--project=$ProjectId",'--format=json') | ConvertFrom-Json
foreach ($policy in $policies) {
    $match = @($remote | Where-Object { $_.displayName -eq $policy.displayName })
    if ($match.Count -gt 1) {
        throw "Resolve the duplicate policy $($policy.displayName) before continuing."
    }
    if ($match.Count -eq 1 -and $match[0].userLabels.managed_by -ne 'bookself_monitoring') {
        throw "Existing policy $($policy.displayName) is managed outside this script."
    }

    $path = [IO.Path]::GetTempFileName()
    try {
        [IO.File]::WriteAllText($path, ($policy | ConvertTo-Json -Depth 10))
        if ($match.Count -eq 0) {
            Invoke-Gcloud @('monitoring','policies','create',"--project=$ProjectId","--policy-from-file=$path")
        } else {
            Invoke-Gcloud @('monitoring','policies','update',$match[0].name,"--project=$ProjectId","--policy-from-file=$path")
        }
    } finally {
        Remove-Item -LiteralPath $path
    }
}

if ($BillingAccount) {
    $name = "Bookself - $ProjectId monthly budget"
    $budgets = Invoke-Gcloud @('billing','budgets','list',"--billing-account=$BillingAccount",'--format=json') | ConvertFrom-Json
    if (!($budgets | Where-Object { $_.displayName -eq $name })) {
        Invoke-Gcloud @('billing','budgets','create',"--billing-account=$BillingAccount","--display-name=$name",
            "--budget-amount=$BudgetAmount","--filter-projects=projects/$ProjectId",
            "--notifications-rule-monitoring-notification-channels=$NotificationChannel",
            '--threshold-rule=percent=0.50','--threshold-rule=percent=0.80','--threshold-rule=percent=1.00')
    }
}

if ($UptimeHost) {
    $uptimeName = "Bookself - $Service /ready"
    $checks = Invoke-Gcloud @('monitoring','uptime','list-configs',"--project=$ProjectId",'--format=json') | ConvertFrom-Json
    if (!($checks | Where-Object { $_.displayName -eq $uptimeName })) {
        Invoke-Gcloud @('monitoring','uptime','create',$uptimeName,
            "--project=$ProjectId",
            "--resource-type=uptime-url",
            "--resource-labels=host=$UptimeHost,project_id=$ProjectId",
            "--path=/ready",
            "--protocol=https",
            "--port=443",
            "--period=5",
            "--timeout=10")
    }
}
