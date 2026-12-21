# WBT POS fallback: creates login wbt_pos (password 4321) and database wbt_pos.
# Use only if you cannot sign in to pgAdmin as postgres. Must run as Administrator.
# It never deletes anything. It briefly trusts local "postgres" logins and always restores pg_hba.conf.
# Temporarily trusts local postgres logins, then restores pg_hba.conf no matter what.
$ErrorActionPreference = "Continue"
$log = Join-Path $PSScriptRoot "create-db.log"
"start $(Get-Date)" | Out-File $log -Encoding utf8
$bin = "C:\Program Files\PostgreSQL\16\bin"
$data = "C:\Program Files\PostgreSQL\16\data"
$hba = Join-Path $data "pg_hba.conf"
$utf8 = New-Object System.Text.UTF8Encoding($false)
$orig = [IO.File]::ReadAllText($hba)
[IO.File]::WriteAllText("$hba.wbtbak", $orig, $utf8)
try {
  [IO.File]::WriteAllText($hba, "host all postgres 127.0.0.1/32 trust`r`n" + $orig, $utf8)
  & "$bin\pg_ctl.exe" reload -D $data *>> $log
  Start-Sleep -Seconds 2
  $sql = @"
DO `$`$ BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'wbt_pos') THEN
    CREATE ROLE wbt_pos LOGIN PASSWORD '4321';
  ELSE
    ALTER ROLE wbt_pos WITH LOGIN PASSWORD '4321';
  END IF;
END `$`$;
"@
  & "$bin\psql.exe" -h 127.0.0.1 -U postgres -d postgres -w -c $sql *>> $log
  $exists = & "$bin\psql.exe" -h 127.0.0.1 -U postgres -d postgres -w -tAc "SELECT 1 FROM pg_database WHERE datname='wbt_pos'"
  if ($exists -ne "1") { & "$bin\psql.exe" -h 127.0.0.1 -U postgres -d postgres -w -c "CREATE DATABASE wbt_pos OWNER wbt_pos" *>> $log }
  else { & "$bin\psql.exe" -h 127.0.0.1 -U postgres -d postgres -w -c "ALTER DATABASE wbt_pos OWNER TO wbt_pos" *>> $log }
}
finally {
  [IO.File]::WriteAllText($hba, $orig, $utf8)
  & "$bin\pg_ctl.exe" reload -D $data *>> $log
  "restored pg_hba.conf $(Get-Date)" | Out-File $log -Append -Encoding utf8
}
