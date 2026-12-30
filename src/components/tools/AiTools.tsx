import type { PreviewHandler } from '@/src/components/ToolRunner';
import { SummarizePdfPanel } from '@/src/components/tools/SummarizePdfPanel';
import { ExtractTablesPanel } from '@/src/components/tools/ExtractTablesPanel';
import { GenerateQuestionsPanel } from '@/src/components/tools/GenerateQuestionsPanel';

export function AiTools({
  slug,
  onPreview,
}: {
  slug: string;
  onPreview: PreviewHandler;
}) {
  if (slug === 'ai-summarize') {
    return <SummarizePdfPanel onPreview={onPreview} />;
  }

  if (slug === 'extract-tables') {
    return <ExtractTablesPanel onPreview={onPreview} />;
  }

  if (slug === 'generate-questions') {
    return <GenerateQuestionsPanel onPreview={onPreview} />;
  }

  return null;
}
