<#
.SYNOPSIS
  Publish the committed HEAD of this repository to a Hugging Face Space (Docker SDK).

.DESCRIPTION
  Run by the participant. Claude Code never runs this script without -DryRun.
  1. Refuses if any tracked file is .env / *.db (secrets or local databases must never be published).
  2. Exports HEAD with `git archive` into a new temp folder (uncommitted changes are NOT included).
  3. Removes files the Space does not need (screenshots, transcripts, tests) and swaps in
     deploy/huggingface/README.md as README.md (Spaces front matter).
  4. Initialises a fresh git repo there, stores binary files (png/ico/pdf/...) with Git LFS (Hugging Face
     rejects plain-git binaries), commits, and force-pushes to https://huggingface.co/spaces/<Space> main.

  The script never reads, stores or prints a token. Git prompts for credentials: username = your Hugging Face
  username, password = a Hugging Face WRITE token. The credential helper is disabled for the push so the token
  is not saved by this script.

.PARAMETER Space
  "<hf-user>/bridger"

.PARAMETER DryRun
  Do everything except the push, and print what would be published.

.EXAMPLE
  .\scripts\deploy_hf.ps1 -Space "my-hf-user/bridger"
#>
param(
    [Parameter(Mandatory = $true)][string]$Space,
    [switch]$DryRun
)

# Native git writes harmless warnings to stderr; Windows PowerShell 5.1 would turn those into terminating
# errors under "Stop". Use "Continue" and check every exit code explicitly instead.
$ErrorActionPreference = "Continue"

function Invoke-Git {
    $out = & git @args 2>&1
    if ($LASTEXITCODE -ne 0) { throw "git $($args -join ' ') failed (exit $LASTEXITCODE):`n$($out -join "`n")" }
    return $out
}

if ($Space -notmatch '^[A-Za-z0-9][A-Za-z0-9_.-]*/[A-Za-z0-9][A-Za-z0-9_.-]*$') {
    throw "Space must look like '<hf-user>/<space-name>', for example 'my-user/bridger'."
}

$repo = ((Invoke-Git rev-parse --show-toplevel) | Select-Object -First 1).ToString().Trim()
Set-Location $repo

$dirty = git status --porcelain
if ($dirty) {
    Write-Warning "You have uncommitted changes. Only the committed HEAD is published; commit first if you want them."
}

# 1. Refuse if secrets or databases are tracked.
$tracked = Invoke-Git ls-files
$forbidden = $tracked | Where-Object { $_ -match '(^|/)\.env$' -or $_ -match '(^|/)\.env\.(?!example$)' -or $_ -match '\.db(-journal)?$' }
if ($forbidden) {
    throw "Refusing to deploy: these tracked files must never be published:`n$($forbidden -join "`n")"
}

# 2. Export HEAD into a fresh temp folder.
$commit = ((Invoke-Git rev-parse --short HEAD) | Select-Object -First 1).ToString().Trim()
$work = Join-Path ([IO.Path]::GetTempPath()) ("bridger-hf-" + [guid]::NewGuid().ToString("N").Substring(0, 8))
$export = Join-Path $work "space"
New-Item -ItemType Directory -Path $export | Out-Null
$zip = Join-Path $work "head.zip"
Invoke-Git archive --format=zip --output="$zip" HEAD | Out-Null
Expand-Archive -Path $zip -DestinationPath $export
Remove-Item $zip

# 3. Trim what the Space does not need; Space README.
$drop = @("docs\transcripts", "tests")
foreach ($d in $drop) {
    $p = Join-Path $export $d
    if (Test-Path $p) { Remove-Item -Recurse -Force $p }
}
# All UI screenshot / screen-capture folders (results\m6*_ui, ...): evidence for the repo, not needed by the Space.
Get-ChildItem -Path (Join-Path $export "results") -Directory -Filter "*_ui" -ErrorAction SilentlyContinue |
    ForEach-Object { Remove-Item -Recurse -Force $_.FullName }
Copy-Item (Join-Path $repo "deploy\huggingface\README.md") (Join-Path $export "README.md") -Force

# Second safety net on the exported tree itself.
$leaks = Get-ChildItem -Path $export -Recurse -Force -File |
    Where-Object { ($_.Name -eq ".env") -or (($_.Name -like ".env.*") -and ($_.Name -ne ".env.example")) -or ($_.Extension -in @(".db", ".db-journal")) }
if ($leaks) {
    Remove-Item -Recurse -Force $work
    throw "Refusing to deploy: secret or database files found in the export:`n$($leaks.FullName -join "`n")"
}

# 4. Fresh repo with LFS for binaries.
Push-Location $export
try {
    Invoke-Git init --quiet --initial-branch=main | Out-Null
    Invoke-Git config core.autocrlf false | Out-Null   # publish files exactly as committed
    & git lfs version *> $null
    if ($LASTEXITCODE -ne 0) { throw "Git LFS is required (Hugging Face rejects plain-git binary files). Install Git for Windows with LFS." }
    Invoke-Git lfs install --local | Out-Null
    Invoke-Git lfs track "*.png" "*.jpg" "*.jpeg" "*.gif" "*.webp" "*.ico" "*.pdf" "*.woff" "*.woff2" "*.mp4" "*.webm" | Out-Null
    Invoke-Git add .gitattributes | Out-Null
    Invoke-Git add --all | Out-Null
    $name = ((Invoke-Git -C $repo config user.name) | Select-Object -First 1).ToString()
    $email = ((Invoke-Git -C $repo config user.email) | Select-Object -First 1).ToString()
    Invoke-Git -c user.name="$name" -c user.email="$email" commit --quiet -m "Deploy Bridger $commit to Hugging Face Spaces" | Out-Null

    $files = @(Invoke-Git ls-files).Count
    $lfs = @(Invoke-Git lfs ls-files).Count
    Write-Host "Prepared $files files ($lfs via Git LFS) from commit $commit in $export"
    Write-Host "Space secret needed: OPENROUTER_API_KEY (SANDBOX_SERVICE_TOKEN optional). No demo password is needed:"
    Write-Host "  BRIDGER_PUBLIC_DEMO=true in the image turns on the one-click 'Enter as ... (demo)' buttons."

    if ($DryRun) {
        Write-Host "DRY RUN: not pushing. Would push to https://huggingface.co/spaces/$Space (branch main)."
        Invoke-Git lfs ls-files | ForEach-Object { Write-Host "  [LFS] $_" }
        return
    }

    Write-Host "Pushing to https://huggingface.co/spaces/$Space ..."
    Write-Host "When git asks: username = your Hugging Face username, password = a Hugging Face WRITE token."
    & git -c credential.helper= push --force "https://huggingface.co/spaces/$Space" main
    if ($LASTEXITCODE -ne 0) { throw "git push failed (exit $LASTEXITCODE)." }
    Write-Host "Pushed. The Space now builds; watch the logs at https://huggingface.co/spaces/$Space"
}
finally {
    Pop-Location
    if (-not $DryRun) { Remove-Item -Recurse -Force $work -ErrorAction SilentlyContinue }
}
