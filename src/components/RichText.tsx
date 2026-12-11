import React, { useEffect, useRef } from 'react';
import { renderRichText } from '../lib/richText';

interface RichTextProps {
  text: string;
  className?: string;
}

export const RichText: React.FC<RichTextProps> = ({ text, className }) => {
  const containerRef = useRef<HTMLSpanElement | null>(null);

  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    renderRichText(el, text);
  }, [text]);

  return <span ref={containerRef} className={className} />;
};
