#!/usr/bin/env npx tsx
/**
 * marshal Workspace Manager — Cross-platform
 *
 * Activates a project workspace:
 * - macOS: desktop spaces, app launching via `open`, AppleScript
 * - Windows: app launching via `start`, PowerShell window management
 * - Linux: app launching via xdg-open, wmctrl for workspaces
 *
 * Usage:
 *   npx tsx scripts/workspace-manager.ts --activate <config_json>
 *   npx tsx scripts/workspace-manager.ts --list-apps
 */

import { execSync } from 'child_process';
import * as os from 'os';

const PLATFORM = os.platform(); // 'darwin' | 'win32' | 'linux'

interface WorkspaceConfig {
  browser_tabs: Array<{ url: string; title?: string }>;
  applications: Array<{ name: string; path?: string; args?: string[] }>;
  terminal_commands: Array<{ command: string; cwd?: string; newTab?: boolean }>;
  desktop_space?: number;
}

// ─── AppleScript helpers ────────────────────────────────────

function runAppleScript(script: string): string {
  try {
    return execSync(`osascript -e '${script.replace(/'/g, "'\\''")}'`, { encoding: 'utf-8' }).trim();
  } catch (e: any) {
    console.error(`[applescript] Error: ${e.message}`);
    return '';
  }
}

function runAppleScriptMultiline(script: string): string {
  try {
    const escaped = script.replace(/\\/g, '\\\\').replace(/"/g, '\\"');
    return execSync(`osascript -e "${escaped}"`, { encoding: 'utf-8' }).trim();
  } catch (e: any) {
    console.error(`[applescript] Error: ${e.message}`);
    return '';
  }
}

// ─── Desktop space management ───────────────────────────────

function getDesktopCount(): number {
  // Mission Control doesn't have a great API, but we can use defaults
  try {
    const result = execSync('defaults read com.apple.spaces spans-displays', { encoding: 'utf-8' }).trim();
    return parseInt(result) || 1;
  } catch {
    return 1;
  }
}

function switchToDesktop(spaceNumber: number): boolean {
  try {
    if (PLATFORM === 'darwin') {
      // macOS: Ctrl+<number> keyboard shortcut via AppleScript
      runAppleScript(`
        tell application "System Events"
          key code ${17 + spaceNumber} using control down
        end tell
      `);
    } else if (PLATFORM === 'linux') {
      // Linux: wmctrl to switch workspace
      execSync(`wmctrl -s ${spaceNumber - 1}`);
    } else if (PLATFORM === 'win32') {
      // Windows: virtual desktop switching requires PowerShell or UI automation
      // Limited support — just log it
      console.log(`[workspace] Windows virtual desktop switching not yet automated`);
      return false;
    }
    console.log(`[workspace] Switched to desktop ${spaceNumber}`);
    return true;
  } catch {
    console.warn(`[workspace] Could not switch to desktop ${spaceNumber}`);
    return false;
  }
}

// ─── Application launching ──────────────────────────────────

function launchApp(appName: string, appPath?: string): boolean {
  try {
    if (PLATFORM === 'darwin') {
      if (appPath) execSync(`open "${appPath}"`);
      else execSync(`open -a "${appName}"`);
    } else if (PLATFORM === 'win32') {
      if (appPath) execSync(`start "" "${appPath}"`, { shell: 'cmd.exe' });
      else execSync(`start "" "${appName}"`, { shell: 'cmd.exe' });
    } else {
      // Linux
      if (appPath) execSync(`${appPath} &`, { shell: '/bin/bash' });
      else execSync(`${appName.toLowerCase()} &`, { shell: '/bin/bash' });
    }
    console.log(`[workspace] Launched ${appName}`);
    return true;
  } catch (e: any) {
    console.error(`[workspace] Failed to launch ${appName}: ${e.message}`);
    return false;
  }
}

function listRunningApps(): string[] {
  try {
    const result = runAppleScript(`
      tell application "System Events"
        set appList to name of every process whose background only is false
        set AppleScript's text item delimiters to ","
        return appList as text
      end tell
    `);
    return result.split(',').map(s => s.trim()).filter(Boolean);
  } catch {
    return [];
  }
}

function listInstalledApps(): string[] {
  try {
    if (PLATFORM === 'darwin') {
      return execSync('ls /Applications/ | grep ".app" | sed "s/.app$//"', { encoding: 'utf-8' }).trim().split('\n').filter(Boolean);
    } else if (PLATFORM === 'win32') {
      // List Start Menu shortcuts
      return execSync('powershell -Command "Get-ChildItem \'C:\\ProgramData\\Microsoft\\Windows\\Start Menu\\Programs\\*.lnk\' -Recurse | ForEach-Object { $_.BaseName }"', { encoding: 'utf-8' }).trim().split('\n').filter(Boolean).slice(0, 50);
    } else {
      // Linux: list .desktop files
      return execSync('ls /usr/share/applications/*.desktop 2>/dev/null | xargs -I{} basename {} .desktop', { encoding: 'utf-8' }).trim().split('\n').filter(Boolean);
    }
  } catch {
    return [];
  }
}

// ─── Terminal commands ──────────────────────────────────────

function runTerminalCommand(command: string, cwd?: string, newTab = false): boolean {
  try {
    if (newTab) {
      // Open a new Terminal tab and run the command
      const cdPart = cwd ? `cd ${JSON.stringify(cwd)} && ` : '';
      runAppleScript(`
        tell application "Terminal"
          activate
          do script "${cdPart}${command.replace(/"/g, '\\"')}"
        end tell
      `);
    } else {
      // Run in background
      const opts: any = { encoding: 'utf-8', timeout: 30000 };
      if (cwd) opts.cwd = cwd;
      execSync(command, opts);
    }
    console.log(`[workspace] Ran command: ${command.substring(0, 60)}...`);
    return true;
  } catch (e: any) {
    console.error(`[workspace] Command failed: ${e.message}`);
    return false;
  }
}

// ─── Browser tabs (opens in default browser) ────────────────

function openBrowserTabs(tabs: Array<{ url: string }>): number {
  let opened = 0;
  for (const tab of tabs) {
    try {
      if (PLATFORM === 'darwin') execSync(`open "${tab.url}"`);
      else if (PLATFORM === 'win32') execSync(`start "" "${tab.url}"`, { shell: 'cmd.exe' });
      else execSync(`xdg-open "${tab.url}" &`, { shell: '/bin/bash' });
      opened++;
    } catch {}
  }
  console.log(`[workspace] Opened ${opened}/${tabs.length} browser tabs`);
  return opened;
}

// ─── Workspace activation ───────────────────────────────────

function activateWorkspace(config: WorkspaceConfig): { success: boolean; steps: string[]; errors: string[] } {
  const steps: string[] = [];
  const errors: string[] = [];

  console.log('[workspace] Activating workspace...');

  // 1. Switch desktop space
  if (config.desktop_space) {
    if (switchToDesktop(config.desktop_space)) {
      steps.push(`Switched to desktop ${config.desktop_space}`);
    } else {
      errors.push(`Could not switch to desktop ${config.desktop_space}`);
    }
  }

  // 2. Launch applications
  for (const app of config.applications || []) {
    if (launchApp(app.name, app.path)) {
      steps.push(`Launched ${app.name}`);
    } else {
      errors.push(`Failed to launch ${app.name}`);
    }
  }

  // Small delay to let apps start
  if (config.applications?.length) {
    execSync('sleep 2');
  }

  // 3. Run terminal commands
  for (const cmd of config.terminal_commands || []) {
    if (runTerminalCommand(cmd.command, cmd.cwd, cmd.newTab)) {
      steps.push(`Ran: ${cmd.command.substring(0, 50)}`);
    } else {
      errors.push(`Failed: ${cmd.command.substring(0, 50)}`);
    }
  }

  // 4. Open browser tabs
  if (config.browser_tabs?.length) {
    const opened = openBrowserTabs(config.browser_tabs);
    steps.push(`Opened ${opened} browser tabs`);
  }

  const success = errors.length === 0;
  console.log(`[workspace] Activation ${success ? 'complete' : 'completed with errors'}: ${steps.length} steps, ${errors.length} errors`);

  return { success, steps, errors };
}

// ─── CLI ────────────────────────────────────────────────────

const args = process.argv.slice(2);

if (args[0] === '--list-apps') {
  console.log('Installed Applications:');
  listInstalledApps().forEach(app => console.log(`  ${app}`));
  console.log('\nRunning Applications:');
  listRunningApps().forEach(app => console.log(`  ${app}`));
} else if (args[0] === '--activate') {
  const configJson = args[1];
  if (!configJson) {
    console.error('Usage: workspace-manager.ts --activate <config_json>');
    process.exit(1);
  }
  try {
    const config = JSON.parse(configJson) as WorkspaceConfig;
    const result = activateWorkspace(config);
    console.log(JSON.stringify(result, null, 2));
    process.exit(result.success ? 0 : 1);
  } catch (e: any) {
    console.error(`Error: ${e.message}`);
    process.exit(1);
  }
} else {
  console.log('marshal Workspace Manager');
  console.log('  --list-apps          List installed and running applications');
  console.log('  --activate <json>    Activate a workspace from JSON config');
}
