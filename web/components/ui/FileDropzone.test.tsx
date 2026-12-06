import { fireEvent, render } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { FileDropzone } from './FileDropzone';

describe('FileDropzone', () => {
  it('keeps every valid file when multiple files are selected together', () => {
    const onFilesChange = vi.fn();
    const { container } = render(
      <FileDropzone
        kind="documentation"
        title="Documentation"
        description="Policies and model cards"
        acceptedExtensions={['.md']}
        maxSizeBytes={1024}
        maxFiles={3}
        files={[]}
        onFilesChange={onFilesChange}
      />,
    );

    const input = container.querySelector('input[type="file"]');
    if (!input) throw new Error('File input was not rendered.');
    const files = [
      new File(['first'], 'first.md', { type: 'text/markdown' }),
      new File(['second'], 'second.md', { type: 'text/markdown' }),
    ];
    fireEvent.change(input, { target: { files } });

    expect(onFilesChange).toHaveBeenCalledWith(
      expect.arrayContaining([
        expect.objectContaining({ name: 'first.md', file: files[0] }),
        expect.objectContaining({ name: 'second.md', file: files[1] }),
      ]),
    );
  });
});
