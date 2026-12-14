import { describe, expect, mock, test } from 'bun:test';
import { createEvent, fireEvent, render, screen } from '@testing-library/react';
import { Dropzone, firstImage, isImageFile } from '@/components/detector/Dropzone';
import { imageFile } from './helpers';

describe('isImageFile', () => {
  test.each([
    ['photo.jpg', 'image/jpeg', true],
    ['photo.heic', '', true], // browsers often report no type for HEIC
    ['photo.AVIF', '', true],
    ['notes.txt', 'text/plain', false],
    ['archive.zip', '', false],
  ])('%s (%s) → %p', (name, type, expected) => {
    expect(isImageFile(new File([], name, { type }))).toBe(expected);
  });
});

describe('firstImage', () => {
  test('skips non-images and handles empty input', () => {
    const text = new File([], 'a.txt', { type: 'text/plain' });
    const image = imageFile();
    expect(firstImage([text, image] as unknown as FileList)).toBe(image);
    expect(firstImage([text] as unknown as FileList)).toBeUndefined();
    expect(firstImage(null)).toBeUndefined();
  });

  test('reads clipboard items of kind "file"', () => {
    const image = imageFile();
    const items = [
      { kind: 'string', getAsFile: () => null },
      { kind: 'file', getAsFile: () => image },
    ];
    expect(firstImage(items as unknown as DataTransferItemList)).toBe(image);
  });
});

describe('<Dropzone>', () => {
  const input = () => screen.getByLabelText(/choose|drop|select/i, { selector: 'input' }) as HTMLInputElement;

  test('the picker is a labelled file input that accepts images', () => {
    render(<Dropzone onFile={() => {}} />);
    expect(input().type).toBe('file');
    expect(input().accept).toContain('image/*');
  });

  test('choosing a file reports it', () => {
    const onFile = mock();
    render(<Dropzone onFile={onFile} />);
    const file = imageFile();
    fireEvent.change(input(), { target: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
  });

  test('dropping an image reports it and clears the drag state', () => {
    const onFile = mock();
    const { container } = render(<Dropzone onFile={onFile} />);
    const zone = container.querySelector('label')!;
    fireEvent.dragOver(zone);
    expect(zone).toHaveAttribute('data-dragging');
    const file = imageFile();
    fireEvent.drop(zone, { dataTransfer: { files: [file] } });
    expect(onFile).toHaveBeenCalledWith(file);
    expect(zone).not.toHaveAttribute('data-dragging');
  });

  test('dropping something else is ignored', () => {
    const onFile = mock();
    const { container } = render(<Dropzone onFile={onFile} />);
    fireEvent.drop(container.querySelector('label')!, {
      dataTransfer: { files: [new File([], 'a.pdf', { type: 'application/pdf' })] },
    });
    expect(onFile).not.toHaveBeenCalled();
  });

  test('pasting an image anywhere on the page reports it', () => {
    const onFile = mock();
    render(<Dropzone onFile={onFile} />);
    const file = imageFile();
    const paste = createEvent.paste(window);
    Object.defineProperty(paste, 'clipboardData', { value: { items: [{ kind: 'file', getAsFile: () => file }] } });
    fireEvent(window, paste);
    expect(onFile).toHaveBeenCalledWith(file);
  });
});
