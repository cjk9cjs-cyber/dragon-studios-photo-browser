import { execFile } from 'node:child_process';
import fs from 'node:fs';
import { rememberDrives } from './paths.js';

let cache = { at: 0, drives: [] };

function fallbackDrives() {
  const drives = [];
  for (let code = 65; code <= 90; code += 1) {
    const letter = String.fromCharCode(code);
    const root = `${letter}:\\`;
    try {
      fs.accessSync(root, fs.constants.R_OK);
      drives.push({ path: root, name: `${letter}:`, type: 'local', unc: null });
    } catch {
      // Empty optical drives and missing letters are skipped.
    }
  }
  return drives;
}

function mapType(type) {
  if (type === 4) return 'network';
  if (type === 2) return 'removable';
  if (type === 5) return 'optical';
  return 'local';
}

export function getDrives() {
  if (Date.now() - cache.at < 15000 && cache.drives.length) {
    rememberDrives(cache.drives);
    return Promise.resolve(cache.drives);
  }
  const script = `
Get-CimInstance Win32_LogicalDisk | ForEach-Object {
  [PSCustomObject]@{
    id = $_.DeviceID
    type = [int]$_.DriveType
    volume = $_.VolumeName
    unc = $_.ProviderName
  }
} | ConvertTo-Json -Compress
`;
  return new Promise((resolve) => {
    execFile('powershell.exe', ['-NoProfile', '-Command', script], { windowsHide: true, timeout: 12000 }, (error, stdout) => {
      if (error || !stdout.trim()) {
        const drives = fallbackDrives();
        cache = { at: Date.now(), drives };
        rememberDrives(drives);
        resolve(drives);
        return;
      }
      try {
        const parsed = JSON.parse(stdout);
        const rows = Array.isArray(parsed) ? parsed : [parsed];
        const drives = rows
          .filter((row) => row?.id)
          .map((row) => {
            const type = mapType(Number(row.type));
            const letter = String(row.id).toUpperCase();
            const volume = row.volume || (type === 'network' ? 'Network' : type === 'removable' ? 'Removable' : 'Local Disk');
            return {
              path: `${letter}\\`,
              name: `${volume} (${letter})`,
              type,
              unc: row.unc || null,
            };
          });
        cache = { at: Date.now(), drives: drives.length ? drives : fallbackDrives() };
        rememberDrives(cache.drives);
        resolve(cache.drives);
      } catch {
        const drives = fallbackDrives();
        cache = { at: Date.now(), drives };
        rememberDrives(drives);
        resolve(drives);
      }
    });
  });
}

export function pickFolder(description = 'Choose the main folder that holds your photos', allowNew = false) {
  const text = String(description).replace(/[\r\n']/g, ' ').slice(0, 180);
  const script = `
Add-Type -AssemblyName System.Windows.Forms
$dialog = New-Object System.Windows.Forms.FolderBrowserDialog
$dialog.Description = '${text}'
$dialog.UseDescriptionForTitle = $true
$dialog.ShowNewFolderButton = $${allowNew ? 'true' : 'false'}
$result = $dialog.ShowDialog()
if ($result -eq [System.Windows.Forms.DialogResult]::OK) {
  [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
  Write-Output $dialog.SelectedPath
}
`;
  return new Promise((resolve, reject) => {
    execFile(
      'powershell.exe',
      ['-NoProfile', '-STA', '-Command', script],
      { windowsHide: false, timeout: 180000 },
      (error, stdout) => {
        if (error?.killed) return reject(new Error('The folder picker was closed.'));
        if (error && !stdout) return reject(error);
        const folder = String(stdout || '').trim();
        if (!folder) return resolve({ cancelled: true });
        resolve({ cancelled: false, path: folder });
      },
    );
  });
}
