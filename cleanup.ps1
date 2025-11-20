# Cleanup script to kill any Node.js processes that might be holding the ZKTeco connection
Write-Host "======================================" -ForegroundColor Cyan
Write-Host "  ZKTeco Connection Cleanup Script" -ForegroundColor Cyan
Write-Host "======================================" -ForegroundColor Cyan
Write-Host ""

# Find all node.exe processes
$nodeProcesses = Get-Process -Name "node" -ErrorAction SilentlyContinue

if ($nodeProcesses) {
    Write-Host "Found $($nodeProcesses.Count) Node.js process(es) running:" -ForegroundColor Yellow
    Write-Host ""
    
    foreach ($proc in $nodeProcesses) {
        Write-Host "  PID: $($proc.Id)" -ForegroundColor White
        Write-Host "  Started: $($proc.StartTime)" -ForegroundColor Gray
        Write-Host "  Memory: $([math]::Round($proc.WorkingSet64/1MB, 2)) MB" -ForegroundColor Gray
        Write-Host ""
    }
    
    $response = Read-Host "Do you want to kill all Node.js processes? (y/n)"
    
    if ($response -eq 'y' -or $response -eq 'Y') {
        Write-Host ""
        Write-Host "Killing Node.js processes..." -ForegroundColor Red
        
        foreach ($proc in $nodeProcesses) {
            try {
                Stop-Process -Id $proc.Id -Force
                Write-Host "  ✓ Killed process $($proc.Id)" -ForegroundColor Green
            } catch {
                Write-Host "  ✗ Failed to kill process $($proc.Id): $_" -ForegroundColor Red
            }
        }
        
        Write-Host ""
        Write-Host "✓ Cleanup complete!" -ForegroundColor Green
        Write-Host "You can now start your application." -ForegroundColor Cyan
    } else {
        Write-Host ""
        Write-Host "Cleanup cancelled." -ForegroundColor Yellow
    }
} else {
    Write-Host "✓ No Node.js processes found running." -ForegroundColor Green
    Write-Host "The connection should be free." -ForegroundColor Cyan
}

Write-Host ""
Write-Host "Press any key to exit..."
$null = $Host.UI.RawUI.ReadKey("NoEcho,IncludeKeyDown")

