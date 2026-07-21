// Iframes the standalone CFO app. Token is forwarded via ?token= so CFO can
// authenticate with the shared Bearer token without the user logging in twice.
export function CFOTab() {
  const cfoUrl = (import.meta as any).env?.VITE_CFO_WEB_URL || 'http://localhost:5174';
  const token = (import.meta as any).env?.VITE_CFO_TOKEN || 'dev-token-change-me';
  const src = `${cfoUrl}/?token=${encodeURIComponent(token)}`;

  return (
    <div className="h-[calc(100vh-4rem)] -mx-4 sm:-mx-6 -my-6">
      <iframe
        src={src}
        title="CFO"
        className="w-full h-full border-0 bg-gray-950"
        allow="clipboard-read; clipboard-write"
      />
    </div>
  );
}
