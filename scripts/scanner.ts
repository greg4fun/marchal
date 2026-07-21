import { createServer, IncomingMessage, ServerResponse } from 'node:http';
import { readdir, readFile, stat } from 'node:fs/promises';
import { join, relative, basename, extname } from 'node:path';
import { createHash } from 'node:crypto';

const API_URL = process.env.API_URL || 'http://localhost:8787';
const SCANNER_PORT = parseInt(process.env.SCANNER_PORT || '3001');

// ─── Filesystem scanning ──────────────────────────────────

async function findMarkdownFiles(dir: string, rootDir: string): Promise<FoundFile[]> {
  const results: FoundFile[] = [];
  try {
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      const fullPath = join(dir, entry.name);
      // Skip hidden dirs, node_modules, .git, dist, build
      if (entry.isDirectory()) {
        if (entry.name.startsWith('.') || ['node_modules', 'dist', 'build', '__pycache__', '.next'].includes(entry.name)) {
          continue;
        }
        const sub = await findMarkdownFiles(fullPath, rootDir);
        results.push(...sub);
      } else if (entry.isFile() && extname(entry.name).toLowerCase() === '.md') {
        try {
          const content = await readFile(fullPath, 'utf-8');
          const fileStat = await stat(fullPath);
          const checksum = createHash('md5').update(content).digest('hex');
          results.push({
            file_path: relative(rootDir, fullPath),
            file_name: basename(fullPath),
            content,
            size_bytes: fileStat.size,
            last_modified: fileStat.mtime.toISOString(),
            checksum,
          });
        } catch {
          // Skip unreadable files
        }
      }
    }
  } catch {
    // Directory not accessible
  }
  return results;
}

interface FoundFile {
  file_path: string;
  file_name: string;
  content: string;
  size_bytes: number;
  last_modified: string;
  checksum: string;
}

// ─── API helpers ───────────────────────────────────────────

async function apiGet(path: string) {
  const res = await fetch(`${API_URL}${path}`);
  return res.json();
}

async function apiPost(path: string, body: any) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

async function apiPut(path: string, body: any) {
  const res = await fetch(`${API_URL}${path}`, {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return res.json();
}

// ─── Scan a single project ────────────────────────────────

async function scanProject(projectId: string) {
  const project: any = await apiGet(`/api/projects/${projectId}`);
  if (!project || !project.local_directory) {
    return { error: 'No local_directory configured', project: project?.name };
  }

  const specs = await findMarkdownFiles(project.local_directory, project.local_directory);
  const result = await apiPost(`/api/projects/${projectId}/local-specs`, { specs });

  return {
    project: project.name,
    directory: project.local_directory,
    files_found: specs.length,
    files: specs.map(s => ({ path: s.file_path, size: s.size_bytes, modified: s.last_modified })),
    ...result,
  };
}

// ─── Scan all projects ────────────────────────────────────

async function scanAll() {
  const projects: any[] = await apiGet('/api/projects');
  const results = [];

  for (const project of projects) {
    if (project.local_directory) {
      const result = await scanProject(project.id);
      results.push(result);
    }
  }

  return { scanned: results.length, results };
}

// ─── Discover projects from a root directory ──────────────

async function discoverProjects(rootDir: string) {
  const discovered = [];
  try {
    const entries = await readdir(rootDir, { withFileTypes: true });
    const existingProjects: any[] = await apiGet('/api/projects');
    const existingSlugs = new Set(existingProjects.map(p => p.slug));
    const existingDirs = new Set(existingProjects.map(p => p.local_directory).filter(Boolean));

    for (const entry of entries) {
      if (!entry.isDirectory() || entry.name.startsWith('.')) continue;

      const fullPath = join(rootDir, entry.name);
      const slug = entry.name.toLowerCase().replace(/[^\w-]/g, '-').replace(/-+/g, '-');

      // Skip if already tracked
      if (existingDirs.has(fullPath)) continue;

      // Check if directory has any .md files
      const mdFiles = await findMarkdownFiles(fullPath, fullPath);
      if (mdFiles.length === 0) continue;

      // Find a spec-like file (README, SPEC, etc.)
      const specFile = mdFiles.find(f =>
        /^(readme|spec|specification|design|overview|project)/i.test(f.file_name)
      ) || mdFiles[0];

      discovered.push({
        name: entry.name.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase()),
        slug,
        local_directory: fullPath,
        md_files: mdFiles.length,
        spec_preview: specFile ? specFile.content.substring(0, 200) : null,
        spec_file: specFile?.file_name,
        already_exists: existingSlugs.has(slug),
      });
    }
  } catch (e: any) {
    return { error: `Cannot read directory: ${e.message}` };
  }

  return { root: rootDir, discovered };
}

// ─── Auto-import discovered project ──────────────────────

async function importProject(rootDir: string, dirName: string) {
  const fullPath = join(rootDir, dirName);
  const slug = dirName.toLowerCase().replace(/[^\w-]/g, '-').replace(/-+/g, '-');
  const name = dirName.replace(/[-_]/g, ' ').replace(/\b\w/g, c => c.toUpperCase());

  // Find md files
  const mdFiles = await findMarkdownFiles(fullPath, fullPath);
  const specFile = mdFiles.find(f =>
    /^(readme|spec|specification|design|overview|project)/i.test(f.file_name)
  ) || mdFiles[0];

  // Create the project
  const project = await apiPost('/api/projects', {
    name,
    slug,
    tagline: specFile ? specFile.content.split('\n').find((l: string) => l.trim() && !l.startsWith('#'))?.trim().substring(0, 100) : null,
  });

  if (project.error) return project;

  // Set local directory
  await apiPut(`/api/projects/${project.id}`, { local_directory: fullPath });

  // Import spec content
  if (specFile) {
    await apiPut(`/api/projects/${project.id}`, { spec_md: specFile.content });
  }

  // Sync all md files
  await apiPost(`/api/projects/${project.id}/local-specs`, { specs: mdFiles });

  return { imported: name, id: project.id, slug, files: mdFiles.length };
}

// ─── HTTP Server ──────────────────────────────────────────

function cors(res: ServerResponse) {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, POST, OPTIONS');
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
}

function json(res: ServerResponse, data: any, status = 200) {
  cors(res);
  res.writeHead(status, { 'Content-Type': 'application/json' });
  res.end(JSON.stringify(data));
}

async function readBody(req: IncomingMessage): Promise<any> {
  return new Promise((resolve) => {
    let body = '';
    req.on('data', chunk => body += chunk);
    req.on('end', () => {
      try { resolve(JSON.parse(body)); }
      catch { resolve({}); }
    });
  });
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url || '/', `http://localhost:${SCANNER_PORT}`);
  const path = url.pathname;

  // CORS preflight
  if (req.method === 'OPTIONS') {
    cors(res);
    res.writeHead(204);
    res.end();
    return;
  }

  try {
    // GET /scan/:projectId — scan a single project
    const scanMatch = path.match(/^\/scan\/(.+)$/);
    if (req.method === 'GET' && scanMatch) {
      const result = await scanProject(scanMatch[1]);
      return json(res, result);
    }

    // GET /scan-all — scan all projects with local_directory
    if (req.method === 'GET' && path === '/scan-all') {
      const result = await scanAll();
      return json(res, result);
    }

    // GET /discover?root=/path/to/projects — discover projects in a directory
    if (req.method === 'GET' && path === '/discover') {
      const root = url.searchParams.get('root');
      if (!root) return json(res, { error: 'root query param required' }, 400);
      const result = await discoverProjects(root);
      return json(res, result);
    }

    // POST /import — import a discovered project
    if (req.method === 'POST' && path === '/import') {
      const body = await readBody(req);
      if (!body.root || !body.dir_name) {
        return json(res, { error: 'root and dir_name required' }, 400);
      }
      const result = await importProject(body.root, body.dir_name);
      return json(res, result);
    }

    // GET /health
    if (path === '/health') {
      return json(res, { status: 'ok', service: 'marshal-scanner' });
    }

    json(res, { error: 'Not found' }, 404);
  } catch (e: any) {
    console.error('Scanner error:', e);
    json(res, { error: e.message }, 500);
  }
});

server.listen(SCANNER_PORT, () => {
  console.log(`\n  marshal Scanner running on http://localhost:${SCANNER_PORT}`);
  console.log('  Endpoints:');
  console.log('    GET  /scan/:projectId     — scan a single project');
  console.log('    GET  /scan-all            — scan all configured projects');
  console.log('    GET  /discover?root=/path — discover projects in directory');
  console.log('    POST /import              — import a discovered project\n');
});
