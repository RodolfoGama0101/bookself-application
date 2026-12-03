param(
    [Parameter(Mandatory = $true)]
    [string]$ProjectId,

    [string]$Region = "us-central1",
    [string]$Repository = "bookself",
    [string]$ServiceAccountName = "bookself-api-sa"
)

$ErrorActionPreference = "Stop"

Write-Host "Configuring project $ProjectId in region $Region (Always Free Tier)..."
gcloud config set project $ProjectId

# 1. Enable required GCP APIs
gcloud services enable `
    run.googleapis.com `
    artifactregistry.googleapis.com `
    firestore.googleapis.com `
    iamcredentials.googleapis.com

# 2. Create Artifact Registry Docker repository (keep images small to stay under 0.5 GB free tier)
$repoExists = gcloud artifacts repositories describe $Repository --location=$Region --format="value(name)" 2>$null
if (-not $repoExists) {
    gcloud artifacts repositories create $Repository `
        --repository-format=docker `
        --location=$Region `
        --description="Bookself API containers"
}

# 3. Create least-privilege Service Account for Cloud Run runtime
$saEmail = "$ServiceAccountName@$ProjectId.iam.gserviceaccount.com"
$saExists = gcloud iam service-accounts describe $saEmail --format="value(email)" 2>$null
if (-not $saExists) {
    gcloud iam service-accounts create $ServiceAccountName `
        --display-name="Bookself Cloud Run Runtime SA"
}

gcloud projects add-iam-policy-binding $ProjectId `
    --member="serviceAccount:$saEmail" `
    --role="roles/datastore.user"

Write-Host ""
Write-Host "Setup complete!"
Write-Host "Next: configure Workload Identity Federation for GitHub Actions and set GCP_PROJECT_ID=$ProjectId in GitHub Variables."
