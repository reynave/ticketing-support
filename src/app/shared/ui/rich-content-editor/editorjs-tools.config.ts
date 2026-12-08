import Header from '@editorjs/header';
import List from '@editorjs/list';
import Checklist from '@editorjs/checklist';
import Quote from '@editorjs/quote';
import Delimiter from '@editorjs/delimiter';
import Table from '@editorjs/table';
import Warning from '@editorjs/warning';
import CodeTool from '@editorjs/code';
import Embed from '@editorjs/embed';
import ImageTool from '@editorjs/image';
import Marker from '@editorjs/marker';
import InlineCode from '@editorjs/inline-code';
import Underline from '@editorjs/underline';

export interface EditorImageUploadResult {
  success: number;
  file?: { url: string };
  /** Alasan gagal (dipakai Image tool untuk log; UI kita memakai `errorMessage`). */
  message?: string;
}

/**
 * Kontrak uploader kustom `@editorjs/image`. Kedua method WAJIB mengembalikan
 * Promise — tool hanya menampilkan peringatan (bukan error) bila yang dikirim
 * bukan Promise, lalu blok Image berakhir kosong.
 */
export interface EditorImageUploader {
  uploadByFile: (file: File | Blob) => Promise<EditorImageUploadResult>;
  uploadByUrl: (url: string) => Promise<EditorImageUploadResult>;
}

/**
 * Konfigurasi tool Editor.js — disamakan dengan demo `editor-test/index.html`
 * (versi dipin di package.json). Dikembalikan sebagai `Record<string, any>`
 * agar tidak bergantung pada tipe internal tiap tool.
 */
export function buildEditorTools(uploader: EditorImageUploader): Record<string, any> {
  return {
    header: {
      class: Header,
      inlineToolbar: true,
      config: { levels: [1, 2, 3, 4], defaultLevel: 2 },
    },
    list: {
      class: List,
      inlineToolbar: true,
      config: { defaultStyle: 'unordered' },
    },
    checklist: {
      class: Checklist,
      inlineToolbar: true,
    },
    quote: {
      class: Quote,
      inlineToolbar: true,
    },
    delimiter: Delimiter,
    table: {
      class: Table,
      inlineToolbar: true,
      config: { rows: 2, cols: 3 },
    },
    warning: {
      class: Warning,
      inlineToolbar: true,
    },
    code: CodeTool,
    // Provider dibatasi agar cocok dengan whitelist sanitizer server
    // (youtube/vimeo/loom/codepen/google). Provider lain akan dibuang server.
    embed: {
      class: Embed,
      config: {
        services: {
          youtube: true,
          vimeo: true,
          loom: true,
          codepen: true,
        },
      },
    },
    image: {
      class: ImageTool,
      config: { uploader },
    },
    marker: Marker,
    inlineCode: InlineCode,
    underline: Underline,
  };
}
