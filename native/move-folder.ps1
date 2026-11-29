$ErrorActionPreference = 'Stop'
$ProgressPreference = 'SilentlyContinue'
[Console]::InputEncoding = [System.Text.UTF8Encoding]::new($false)
[Console]::OutputEncoding = [System.Text.UTF8Encoding]::new($false)

# This fixed program receives paths as data, never as PowerShell source.
# .NET Framework Directory.Move calls Win32 MoveFile without replacement.
try {
    $request = [Console]::In.ReadToEnd() | ConvertFrom-Json
    if (($request.source -isnot [string]) -or ($request.target -isnot [string])) {
        throw [System.ArgumentException]::new('Invalid move request')
    }
    [System.IO.Directory]::Move($request.source, $request.target)
    exit 0
} catch {
    $exception = $_.Exception
    while ($null -ne $exception.InnerException) {
        $exception = $exception.InnerException
    }
    [Console]::Error.WriteLine((@{ win32 = ($exception.HResult -band 65535) } | ConvertTo-Json -Compress))
    exit 1
}
