param(
    [Parameter(Mandatory = $true)]
    [string]$ProjectId,

    [string]$Region = "us-central1",
    [string]$Repository = "bookself",
    [string]$ServiceAccountName = "bookself-api-sa",
    [int]$KeepImagesCount = 3
)

$ErrorActionPreference = "Stop"

Write-Host "Configuring project $ProjectId in region $Region (Always Free Tier)..."
gcloud config set project $ProjectId

# 1. Enable required GCP APIs
gcloud services enable `
    run.googleapis.com `
    artifactregistry.googleapis.com `
    firestore.googleapis.com `
    iamcredentials.googleapis.com `
    identitytoolkit.googleapis.com `
    monitoring.googleapis.com `
    billingbudgets.googleapis.com `
    firebasehosting.googleapis.com `
    firebase.googleapis.com `
    secretmanager.googleapis.com `
    --project=$ProjectId `
    --quiet

# 1b. Enable Firestore TTL policy for idempotencyKeys.expiresAt
gcloud firestore fields ttls update expiresAt `
    --collection-group=idempotencyKeys `
    --enable-ttl `
    --project=$ProjectId `
    --quiet

# 2. Create Artifact Registry Docker repository and cleanup policy (stay under 0.5 GB free tier)
$repoExists = gcloud artifacts repositories describe $Repository --project=$ProjectId --location=$Region --format="value(name)" 2>$null
if (-not $repoExists) {
    gcloud artifacts repositories create $Repository `
        --project=$ProjectId `
        --repository-format=docker `
        --location=$Region `
        --description="Bookself API containers" `
        --quiet
}

$cleanupPolicies = @(
    @{
        name               = "keep-recent"
        action             = @{ type = "Keep" }
        mostRecentVersions = @{ keepCount = $KeepImagesCount }
    },
    @{
        name      = "delete-old"
        action    = @{ type = "Delete" }
        condition = @{ tagState = "ANY"; olderThan = "86400s" }
    }
)
$policyPath = [IO.Path]::GetTempFileName()
try {
    [IO.File]::WriteAllText($policyPath, ($cleanupPolicies | ConvertTo-Json -Depth 5))
    gcloud artifacts repositories set-cleanup-policies $Repository `
        --project=$ProjectId `
        --location=$Region `
        --policy=$policyPath `
        --quiet
} finally {
    Remove-Item -LiteralPath $policyPath -ErrorAction SilentlyContinue
}

# 3. Create least-privilege Service Account for Cloud Run runtime
$saEmail = "$ServiceAccountName@$ProjectId.iam.gserviceaccount.com"
$saExists = gcloud iam service-accounts describe $saEmail --project=$ProjectId --format="value(email)" 2>$null
if (-not $saExists) {
    gcloud iam service-accounts create $ServiceAccountName `
        --project=$ProjectId `
        --display-name="Bookself Cloud Run Runtime SA" `
        --quiet
}

foreach ($role in @("roles/datastore.user", "roles/firebaseauth.admin")) {
    gcloud projects add-iam-policy-binding $ProjectId `
        --member="serviceAccount:$saEmail" `
        --role=$role `
        --condition=None `
        --quiet
}

Write-Host ""
Write-Host "Setup complete!"
Write-Host "Next: configure Workload Identity Federation for GitHub Actions and set GCP_PROJECT_ID=$ProjectId in GitHub Variables."
