$ErrorActionPreference = "Stop"

# Read the opencode-go key from OpenCode's local credentials and inject it
# into this process as OPENCODE_API_KEY. The key is never printed or written.
$authPath = Join-Path $env:USERPROFILE ".local\share\opencode\auth.json"
if (Test-Path $authPath) {
    $auth = Get-Content $authPath -Raw | ConvertFrom-Json
    $cred = $auth.'opencode-go'
    if ($cred -and $cred.key) {
        $env:OPENCODE_API_KEY = $cred.key
    }
}

if (-not $env:OPENCODE_API_KEY) {
    Write-Warning "OPENCODE_API_KEY is not set. Configure it or sign in to OpenCode first."
}

# Keep Chinese output readable in the Windows console.
try { [Console]::OutputEncoding = [System.Text.Encoding]::UTF8 } catch { }

& node --import tsx src\index.ts
exit $LASTEXITCODE
