// Beberapa tool Editor.js belum menyertakan deklarasi tipe (field types/typings
// kosong di package.json). Deklarasi ambient ini mencegah error TS7016 saat
// `strict` aktif. Tool yang sudah punya .d.ts tidak perlu dideklarasikan ulang.
declare module '@editorjs/checklist' {
  const Checklist: any;
  export default Checklist;
}

declare module '@editorjs/marker' {
  const Marker: any;
  export default Marker;
}

declare module '@editorjs/warning' {
  const Warning: any;
  export default Warning;
}

// @editorjs/embed punya dist/index.d.ts tetapi `exports` map-nya tidak memuat
// kondisi "types" sehingga TS (moduleResolution: bundler) gagal menemukannya.
declare module '@editorjs/embed' {
  const Embed: any;
  export default Embed;
}
