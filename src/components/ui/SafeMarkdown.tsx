import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';

const ALLOWED_LINK_PROTOCOLS = new Set(['https:', 'http:', 'mailto:']);

export function sanitizeMarkdownUrl(rawUrl: string): string {
  const trimmed = rawUrl.trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('#')) return trimmed;
  try {
    const parsed = new URL(trimmed);
    if (ALLOWED_LINK_PROTOCOLS.has(parsed.protocol.toLowerCase())) {
      return parsed.toString();
    }
    return '';
  } catch {
    return '';
  }
}

interface SafeMarkdownProps {
  children: string;
}

/**
 * XSS-hardened Markdown renderer that blocks raw HTML, dangerous elements,
 * and unsafe URL protocols (javascript:, data:, vbscript:).
 */
export function SafeMarkdown({ children }: SafeMarkdownProps) {
  return (
    <ReactMarkdown
      remarkPlugins={[remarkGfm]}
      skipHtml
      urlTransform={sanitizeMarkdownUrl}
      disallowedElements={['script', 'iframe', 'object', 'embed', 'form']}
      components={{
        a: ({ href, children: linkChildren }) => {
          const safeHref = href ? sanitizeMarkdownUrl(href) : '';
          if (!safeHref) {
            return <span className="underline decoration-dotted">{linkChildren}</span>;
          }
          const isExternal = safeHref.startsWith('http://') || safeHref.startsWith('https://');
          return (
            <a
              href={safeHref}
              target={isExternal ? '_blank' : undefined}
              rel={isExternal ? 'noopener noreferrer nofollow' : undefined}
              className="font-medium text-blue-600 underline underline-offset-2 hover:text-blue-700 dark:text-blue-400 dark:hover:text-blue-300"
            >
              {linkChildren}
            </a>
          );
        },
      }}
    >
      {children}
    </ReactMarkdown>
  );
}
