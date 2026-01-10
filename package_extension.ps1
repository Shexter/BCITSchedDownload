# PowerShell script to package the Chrome Extension
# Usage: Right-click and "Run with PowerShell" or run from terminal: .\package_extension.ps1

$ErrorActionPreference = "Stop"
$zipName = "myBCIT_Schedule_Exporter_v2.zip"
# Generate temp dir name first
$tempDirName = "temp_build_$(Get-Random)"

$excludeList = @(
    ".git", 
    ".gitignore", 
    ".vscode", 
    "*.md", 
    "part-time-scripts", 
    "*.zip", 
    "package_extension.ps1",
    "node_modules",
    ".DS_Store",
    "Thumbs.db",
    "config.example.js",
    $tempDirName
)

Write-Host "Packaging extension..." -ForegroundColor Cyan

# Remove old zip if it exists
if (Test-Path $zipName) {
    Remove-Item $zipName
    Write-Host "Removed old $zipName" -ForegroundColor Gray
}

# Create a temporary directory for the build
New-Item -ItemType Directory -Path $tempDirName | Out-Null
$tempDirPath = Join-Path (Get-Location) $tempDirName

try {
    # Get all files in the current directory
    # IMPORTANT: Explicitly exclude the temp directory itself to prevent recursion
    $files = Get-ChildItem -Path . -Exclude $excludeList

    foreach ($file in $files) {
        if ($file.Name -eq $tempDirName) { continue } # Double check
        
        # Copy file to temp dir
        Copy-Item -Path $file.FullName -Destination $tempDirPath -Recurse -Force
    }

    # Setup zip file path
    $destinationPath = Join-Path (Get-Location) $zipName

    # Create Zip
    # Note: Using $tempDirPath\* ensures we zip the CONTENTS, not the folder itself
    Compress-Archive -Path "$tempDirPath\*" -DestinationPath $destinationPath

    Write-Host "Success! Created $zipName" -ForegroundColor Green
    Write-Host "Location: $destinationPath" -ForegroundColor White
    Write-Host ""
    Write-Host "REMINDER: Verify 'config.js' keys before uploading." -ForegroundColor Yellow

} catch {
    Write-Error "Failed to zip: $_"
} finally {
    # Cleanup temp directory
    if (Test-Path $tempDirPath) {
        Remove-Item -Path $tempDirPath -Recurse -Force
    }
}
