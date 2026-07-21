import { useMemo } from 'react';
import { marked } from 'marked';
import DOMPurify from 'dompurify';

// Configure marked for dark theme output
marked.setOptions({
  gfm: true,
  breaks: true,
});

function renderMarkdownToHtml(md: string): string {
  const raw = marked.parse(md, { async: false }) as string;
  return DOMPurify.sanitize(raw, {
    ADD_ATTR: ['target', 'class'],
  });
}

export function MarkdownPreview({ content, className }: { content: string; className?: string }) {
  const html = useMemo(() => renderMarkdownToHtml(content), [content]);

  return (
    <div
      className={`markdown-preview ${className || ''}`}
      dangerouslySetInnerHTML={{ __html: html || '<span class="text-gray-600">No content.</span>' }}
    />
  );
}

// Shared render function for components that need raw HTML string
export { renderMarkdownToHtml };
