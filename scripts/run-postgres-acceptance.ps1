$ErrorActionPreference = 'Stop'

$projectRoot = Split-Path -Parent $PSScriptRoot
$composeFile = Join-Path $projectRoot 'compose.postgres-test.yaml'
$logDirectory = Join-Path $projectRoot 'tmp'
$logFile = Join-Path $logDirectory 'postgres-acceptance.log'
$databaseUrl = 'postgresql://material_atlas_migrator@127.0.0.1:55432/material_atlas_test'

New-Item -ItemType Directory -Force -Path $logDirectory | Out-Null
Set-Location $projectRoot

function Write-Step {
  param([string]$Message)
  Write-Host "`n=== $Message ==="
}

Start-Transcript -Path $logFile -Force | Out-Null
try {
  Write-Step 'Docker server'
  docker info --format 'ServerVersion={{.ServerVersion}} OS={{.OperatingSystem}} Name={{.Name}}'

  Write-Step 'Start PostgreSQL test container'
  docker compose -f $composeFile up -d

  Write-Step 'Wait for PostgreSQL health'
  $healthy = $false
  for ($attempt = 1; $attempt -le 30; $attempt++) {
    $state = docker inspect --format '{{.State.Health.Status}}' material-atlas-postgres-test 2>$null
    if ($state -eq 'healthy') {
      $healthy = $true
      break
    }
    Start-Sleep -Seconds 2
  }
  if (-not $healthy) {
    docker ps --filter 'name=material-atlas-postgres-test'
    docker logs material-atlas-postgres-test
    throw 'PostgreSQL test container did not become healthy.'
  }
  docker ps --filter 'name=material-atlas-postgres-test' --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'

  Write-Step 'PostgreSQL version and role attributes'
  docker exec material-atlas-postgres-test psql -U material_atlas_migrator -d material_atlas_test -X -v ON_ERROR_STOP=1 -c 'SELECT version();'
  docker exec material-atlas-postgres-test psql -U material_atlas_migrator -d material_atlas_test -X -v ON_ERROR_STOP=1 -c "SELECT rolname, rolsuper, rolbypassrls, rolcreaterole FROM pg_roles WHERE rolname = current_user;"

  $env:DATABASE_URL = $databaseUrl
  $env:TEST_DATABASE_URL = $databaseUrl

  Write-Step 'Database migration'
  npm run db:migrate

  Write-Step 'Real PostgreSQL RLS integration test'
  npm run test:postgres

  Write-Step 'Full test suite'
  npm test

  Write-Step 'Final container status'
  docker ps --filter 'name=material-atlas-postgres-test' --format 'table {{.Names}}\t{{.Image}}\t{{.Status}}\t{{.Ports}}'
  Write-Host "Acceptance log: $logFile"
}
finally {
  Stop-Transcript | Out-Null
}
