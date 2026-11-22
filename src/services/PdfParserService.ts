import * as pdfjsLib from 'pdfjs-dist';

// Configure pdfjs-dist worker using Vite's asset URL resolution
try {
  pdfjsLib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/build/pdf.worker.min.mjs',
    import.meta.url
  ).toString();
} catch {
  // Fallback CDN worker if bundler URL resolution is unavailable
  pdfjsLib.GlobalWorkerOptions.workerSrc = `https://cdnjs.cloudflare.com/ajax/libs/pdf.js/${pdfjsLib.version}/pdf.worker.min.mjs`;
}

export interface ParsedPdfDocument {
  fileName: string;
  pageCount: number;
  text: string;
  wordCount: number;
}

class PdfParserServiceClass {
  private decodeXmlEntities(raw: string): string {
    return raw
      .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) =>
        String.fromCodePoint(parseInt(hex, 16))
      )
      .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)))
      .replace(/&lt;/g, '<')
      .replace(/&gt;/g, '>')
      .replace(/&quot;/g, '"')
      .replace(/&apos;/g, "'")
      .replace(/&amp;/g, '&');
  }

  private async inflateDeflateRaw(compressed: Uint8Array): Promise<Uint8Array> {
    if (typeof DecompressionStream !== 'undefined') {
      const ds = new DecompressionStream('deflate-raw');
      const copy = new Uint8Array(compressed.byteLength);
      copy.set(compressed);
      const stream = new Blob([copy]).stream().pipeThrough(ds);
      const buf = await new Response(stream).arrayBuffer();
      return new Uint8Array(buf);
    }
    throw new Error('DEFLATE decompression is not supported in this runtime.');
  }

  private extractPlainTextFromWordXml(xmlText: string): string {
    const cleaned = xmlText
      .replace(/<w:instrText[\s\S]*?<\/w:instrText>/gi, ' ')
      .replace(/<w:delText[\s\S]*?<\/w:delText>/gi, ' ')
      .replace(/<\/w:p>/gi, '\n')
      .replace(/<\/w:tr>/gi, '\n')
      .replace(/<\/w:tc>/gi, ' | ')
      .replace(/<w:(?:br|cr)[^>]*\/?>/gi, '\n')
      .replace(/<w:tab[^>]*\/?>/gi, ' ')
      .replace(/<[^>]+>/g, '');

    return this.decodeXmlEntities(cleaned)
      .replace(/[ \t]+\n/g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .replace(/[ \t]{2,}/g, ' ')
      .trim();
  }

  /**
   * Pure on-device .docx (OpenXML ZIP) parser using Central Directory + deflate-raw.
   */
  async extractTextFromDocxBuffer(arrayBuffer: ArrayBuffer): Promise<string> {
    const bytes = new Uint8Array(arrayBuffer);
    if (bytes.length < 22) {
      throw new Error('File is too small to be a valid .docx archive.');
    }

    const view = new DataView(
      arrayBuffer,
      0,
      bytes.byteLength
    );

    // 1. Locate End of Central Directory (PK\x05\x06)
    const minOffset = Math.max(0, bytes.length - 65557);
    let eocdOffset = -1;
    for (let i = bytes.length - 22; i >= minOffset; i--) {
      if (
        bytes[i] === 0x50 &&
        bytes[i + 1] === 0x4b &&
        bytes[i + 2] === 0x05 &&
        bytes[i + 3] === 0x06
      ) {
        eocdOffset = i;
        break;
      }
    }

    if (eocdOffset === -1) {
      throw new Error('Invalid .docx archive (ZIP directory not found).');
    }

    const totalEntries = view.getUint16(eocdOffset + 10, true);
    const cdOffset = view.getUint32(eocdOffset + 16, true);

    const decoder = new TextDecoder('utf-8', { fatal: false });
    const xmlSections: string[] = [];

    let cursor = cdOffset;
    for (let entryIdx = 0; entryIdx < totalEntries; entryIdx++) {
      if (cursor + 46 > bytes.length) break;
      if (view.getUint32(cursor, true) !== 0x02014b50) break;

      const compressionMethod = view.getUint16(cursor + 10, true);
      const compressedSize = view.getUint32(cursor + 20, true);
      const fileNameLen = view.getUint16(cursor + 28, true);
      const extraLen = view.getUint16(cursor + 30, true);
      const commentLen = view.getUint16(cursor + 32, true);
      const localHeaderOffset = view.getUint32(cursor + 42, true);

      const fileName = decoder.decode(
        bytes.subarray(cursor + 46, cursor + 46 + fileNameLen)
      );
      cursor += 46 + fileNameLen + extraLen + commentLen;

      const isTargetXml =
        fileName === 'word/document.xml' ||
        /^word\/header\d*\.xml$/i.test(fileName) ||
        /^word\/footer\d*\.xml$/i.test(fileName);

      if (!isTargetXml || compressedSize === 0) continue;
      if (localHeaderOffset + 30 > bytes.length) continue;
      if (view.getUint32(localHeaderOffset, true) !== 0x04034b50) continue;

      const localNameLen = view.getUint16(localHeaderOffset + 26, true);
      const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
      const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
      const dataEnd = dataStart + compressedSize;
      if (dataEnd > bytes.length) continue;

      const compressedPayload = bytes.subarray(dataStart, dataEnd);
      let rawXmlBytes: Uint8Array;
      if (compressionMethod === 0) {
        rawXmlBytes = compressedPayload;
      } else if (compressionMethod === 8) {
        rawXmlBytes = await this.inflateDeflateRaw(compressedPayload);
      } else {
        continue;
      }

      const xmlStr = decoder.decode(rawXmlBytes);
      const text = this.extractPlainTextFromWordXml(xmlStr);
      if (text) {
        if (fileName === 'word/document.xml') {
          xmlSections.unshift(text);
        } else {
          xmlSections.push(text);
        }
      }
    }

    return xmlSections.join('\n\n').trim();
  }

  parsePastedBriefText(
    rawText: string,
    moduleCode: string = 'ASSIGNMENT'
  ): ParsedPdfDocument {
    const cleaned = rawText
      .replace(/\r\n/g, '\n')
      .replace(/[ \t]+/g, ' ')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
    const wordCount = cleaned.split(/\s+/).filter(Boolean).length;
    return {
      fileName: `${moduleCode.toUpperCase()}_Pasted_Brief.txt`,
      pageCount: Math.max(1, Math.ceil(wordCount / 280)),
      text: cleaned,
      wordCount,
    };
  }

  /**
   * Extracts text from a local PDF, DOCX, TXT, or Markdown File strictly on-device
   * without sending raw binary files to any third-party backend.
   */
  async extractTextFromPdfFile(file: File): Promise<ParsedPdfDocument> {
    const arrayBuffer = await file.arrayBuffer();
    const lowerName = file.name.toLowerCase();

    const isPlainText =
      lowerName.endsWith('.txt') ||
      lowerName.endsWith('.md') ||
      file.type === 'text/plain' ||
      file.type === 'text/markdown';

    if (isPlainText) {
      const decoder = new TextDecoder('utf-8', { fatal: false });
      const cleaned = decoder
        .decode(arrayBuffer)
        .replace(/[^\x20-\x7E\u0400-\u04FF\n\r\t]/g, ' ')
        .replace(/[ \t]+/g, ' ')
        .trim();
      const words = cleaned.split(/\s+/).filter(Boolean).length;
      return {
        fileName: file.name,
        pageCount: Math.max(1, Math.ceil(words / 280)),
        text: cleaned || 'No selectable text layer found in PDF.',
        wordCount: words,
      };
    }

    const isDocx =
      lowerName.endsWith('.docx') ||
      file.type ===
        'application/vnd.openxmlformats-officedocument.wordprocessingml.document';

    if (isDocx) {
      const extracted = await this.extractTextFromDocxBuffer(arrayBuffer);
      const words = extracted.split(/\s+/).filter(Boolean).length;
      if (words < 10) {
        throw new Error(
          'Unable to extract enough readable text from this .docx file.'
        );
      }
      return {
        fileName: file.name,
        pageCount: Math.max(1, Math.ceil(words / 280)),
        text: extracted,
        wordCount: words,
      };
    }

    try {
      const loadingTask = pdfjsLib.getDocument({
        data: new Uint8Array(arrayBuffer),
      });
      const pdf = await loadingTask.promise;
      const numPages = pdf.numPages;
      const pageTexts: string[] = [];
      let rawWordCount = 0;

      for (let pageNum = 1; pageNum <= numPages; pageNum++) {
        const page = await pdf.getPage(pageNum);
        const textContent = await page.getTextContent();
        const pageStr = textContent.items
          .map((item: any) => ('str' in item ? item.str : ''))
          .join(' ')
          .trim();
        if (pageStr) {
          rawWordCount += pageStr.split(/\s+/).filter(Boolean).length;
          pageTexts.push(`--- [PAGE ${pageNum}] ---\n${pageStr}`);
        }
      }

      if (rawWordCount < 10 || pageTexts.length === 0) {
        return {
          fileName: file.name,
          pageCount: numPages,
          text: 'No selectable text layer found in PDF.',
          wordCount: 0,
        };
      }

      const fullText = pageTexts.join('\n\n').trim();

      return {
        fileName: file.name,
        pageCount: numPages,
        text: fullText,
        wordCount: rawWordCount,
      };
    } catch (err) {
      console.warn('pdfjs-dist worker fallback check:', err);
      const decoder = new TextDecoder('utf-8', { fatal: false });
      const raw = decoder.decode(arrayBuffer);
      if (raw.trimStart().startsWith('%PDF-') || lowerName.endsWith('.pdf')) {
        throw new Error(
          'Unable to extract text from this PDF. It may be scanned, encrypted, or corrupted.'
        );
      }
      const cleaned = raw
        .replace(/[^\x20-\x7E\u0400-\u04FF\n\r\t]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();
      const words = cleaned.split(/\s+/).filter(Boolean).length;
      return {
        fileName: file.name,
        pageCount: Math.max(1, Math.ceil(words / 280)),
        text: cleaned,
        wordCount: words,
      };
    }
  }
}

export const PdfParserService = new PdfParserServiceClass();
