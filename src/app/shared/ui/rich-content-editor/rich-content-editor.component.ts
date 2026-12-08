import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import {
  AfterViewInit,
  Component,
  ElementRef,
  EventEmitter,
  Input,
  OnChanges,
  OnDestroy,
  OnInit,
  Output,
  SimpleChanges,
  ViewChild,
  inject,
} from '@angular/core';
import EditorJS from '@editorjs/editorjs';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { environment } from '../../../../environments/environment';
import {
  buildEditorTools,
  EditorImageUploader,
  EditorImageUploadResult,
} from './editorjs-tools.config';

export type RichContentField = 'description' | 'taskSolution';

export interface RichContentPublishedEvent {
  field: RichContentField;
  json: any;
  html: string;
}

export interface RichContentDraftEvent {
  field: RichContentField;
  json: any;
}

interface RichContentResponse {
  field: string;
  json: any;
  html: string;
  published: boolean;
  publishedDate: string | null;
  publishedBy: string | null;
}

/**
 * Editor konten rich (Editor.js) dengan pola server "draft JSON + published HTML".
 *
 * - Draft  : JSON Editor.js disimpan ke kolom `*Json` (PUT /ticket/:id/content/:field).
 * - Publish: server me-render JSON -> HTML + sanitize, lalu menulis kolom lama
 *            `description` / `taskSolution` (POST /ticket/:id/content/:field/publish).
 *
 * Komponen ini TIDAK mengirim `description`/`taskSolution` lewat legacy
 * `PUT /api/ticket/:id`; parent yang mengurus field tersebut.
 */
@Component({
  selector: 'app-rich-content-editor',
  standalone: true,
  imports: [CommonModule],
  templateUrl: './rich-content-editor.component.html',
  styleUrl: './rich-content-editor.component.css',
})
export class RichContentEditorComponent implements OnInit, AfterViewInit, OnChanges, OnDestroy {
  @Input({ required: true }) ticketId = '';
  @Input({ required: true }) field: RichContentField = 'description';
  /** false = mode lihat (hanya render HTML publish). */
  @Input() editable = false;
  /** Izin publish (mis. permission update + task belum closed). */
  @Input() canPublish = true;
  /** HTML publish dari parent, dipakai sebagai fallback tampilan. */
  @Input() initialHtml = '';
  @Input() placeholder = 'Mulai menulis, atau ketik / untuk menambah blok...';
  /**
   * Aktifkan autosave draft (debounce) setiap isi editor berubah — dipakai di
   * modal editor supaya perubahan tersimpan tanpa tombol "Save draft".
   * Publish tetap manual dan hanya HTML publish yang tampil di halaman.
   */
  @Input() autoSave = false;
  @Input() autoSaveDelay = 1500;
  /** false = sembunyikan tombol Save draft / Publish bawaan komponen. */
  @Input() showActions = true;

  @Output() published = new EventEmitter<RichContentPublishedEvent>();
  @Output() draftSaved = new EventEmitter<RichContentDraftEvent>();
  @Output() editRequested = new EventEmitter<void>();

  @ViewChild('holder') private holder?: ElementRef<HTMLDivElement>;

  private readonly apiService = inject(ApiService);
  private readonly http = inject(HttpClient);

  private editor: EditorJS | null = null;
  private editorReady = false;
  private dataApplied = false;
  private destroyed = false;

  loading = false;
  saving = false;
  publishing = false;
  errorMessage = '';
  successMessage = '';

  /** Status autosave draft (dipakai saat `autoSave` = true). */
  autoSaveState: 'idle' | 'pending' | 'saving' | 'saved' = 'idle';
  private autoSaveArmed = false;
  private autoSaveTimer: ReturnType<typeof setTimeout> | null = null;
  private autoSaveStateTimer: ReturnType<typeof setTimeout> | null = null;

  // ------------------------------------------------------------ upload gambar
  /** Jumlah upload gambar yang sedang berjalan (0 = tidak ada). */
  private uploadInFlight = 0;
  /** Autosave yang ditahan selama upload (blok Image masih berisi preview base64). */
  private autoSaveDeferred = false;
  private pasteFallbackAttached = false;

  /** Dipakai template: tampilkan status "Mengunggah gambar..." + kunci tombol. */
  get uploadingImages(): boolean {
    return this.uploadInFlight > 0;
  }

  draftJson: any = null;
  serverHtml = '';
  publishedFlag = false;
  publishedDate: string | null = null;

  get previewHtml(): string {
    return this.serverHtml || this.initialHtml || '';
  }

  get hasDraftJson(): boolean {
    const blocks = this.draftJson?.blocks;
    return Array.isArray(blocks) && blocks.length > 0;
  }

  get hasLegacyHtml(): boolean {
    return !this.hasDraftJson && (!!this.serverHtml || !!this.initialHtml);
  }

  ngOnInit(): void {
    void this.loadContent();
  }

  ngOnChanges(changes: SimpleChanges): void {
    // Holder selalu ada di DOM, tetapi editor baru diinisialisasi saat pertama
    // kali terlihat (mode edit) agar pengukuran lebar Editor.js benar.
    if (changes['editable'] && this.editable && !this.editor && !this.destroyed) {
      setTimeout(() => void this.initEditor());
    }
  }

  ngAfterViewInit(): void {
    if (this.editable) {
      // Beri jeda satu tick agar holder (mis. di dalam modal) sudah punya lebar
      // sebelum Editor.js mengukur layout-nya.
      setTimeout(() => void this.initEditor());
    }
  }

  ngOnDestroy(): void {
    this.destroyed = true;
    this.clearAutoSaveTimers();
    this.destroyEditor();
  }

  private async loadContent(): Promise<void> {
    if (!this.ticketId) {
      return;
    }

    this.loading = true;
    this.errorMessage = '';

    try {
      const response = await firstValueFrom(
        this.apiService.get(`/ticket/${this.ticketId}/content/${this.field}`),
      );
      const data: RichContentResponse | null = response?.data ?? null;

      if (data) {
        this.draftJson = data.json ?? null;
        this.serverHtml = data.html || '';
        this.publishedFlag = !!data.published;
        this.publishedDate = data.publishedDate || null;
      }
    } catch (error: any) {
      this.errorMessage = error?.error?.message || 'Gagal memuat konten.';
    } finally {
      this.loading = false;
      await this.applyDataOnce();
    }
  }

  private async initEditor(): Promise<void> {
    if (this.editor || this.destroyed || !this.holder) {
      return;
    }

    const uploader: EditorImageUploader = this.buildImageUploader();

    const config: any = {
      holder: this.holder.nativeElement,
      placeholder: this.placeholder,
      autofocus: false,
      minHeight: 120,
      tools: buildEditorTools(uploader),
      onChange: () => this.handleEditorChange(),
    };

    this.editor = new EditorJS(config);

    try {
      await this.editor.isReady;
      this.editorReady = true;
      this.attachPasteFallback();
      await this.applyDataOnce();
    } catch {
      this.editorReady = false;
      this.errorMessage = this.errorMessage || 'Gagal menginisialisasi editor.';
    }

    // Hindari autosave yang terpicu oleh proses render awal data draft.
    setTimeout(() => {
      if (!this.destroyed) {
        this.autoSaveArmed = true;
      }
    }, 300);
  }

  private async applyDataOnce(): Promise<void> {
    if (this.dataApplied || !this.editorReady || !this.editor || !this.hasDraftJson) {
      return;
    }

    this.dataApplied = true;

    try {
      await this.editor.render(this.draftJson);
    } catch {
      // Draft JSON rusak tidak boleh memblokir halaman.
    }
  }

  private destroyEditor(): void {
    if (!this.editor) {
      return;
    }

    this.detachPasteFallback();

    try {
      this.editor.destroy();
    } catch {
      // noop
    }

    this.editor = null;
    this.editorReady = false;
  }

  requestEdit(): void {
    if (!this.editable) {
      this.editRequested.emit();
    }
  }

  // ---------------------------------------------------------------- autosave
  // Autosave hanya menyimpan DRAFT (JSON). Publish tetap aksi manual pemanggil.

  private handleEditorChange(): void {
    if (!this.autoSave || !this.autoSaveArmed || !this.editable || this.destroyed) {
      return;
    }

    // Saat gambar masih diunggah, blok Image berisi preview base64. Menyimpannya
    // berarti draft JSON ikut membengkak, jadi autosave ditahan dulu.
    if (this.uploadInFlight > 0) {
      this.autoSaveDeferred = true;
      this.autoSaveState = 'pending';
      return;
    }

    this.autoSaveState = 'pending';
    this.scheduleAutoSave(Math.max(500, this.autoSaveDelay));
  }

  /** Lanjutkan autosave yang ditahan setelah semua upload gambar selesai. */
  private resumeAutoSaveAfterUpload(): void {
    if (!this.autoSaveDeferred || this.destroyed) {
      return;
    }

    this.autoSaveDeferred = false;

    if (!this.autoSave) {
      return;
    }

    this.autoSaveState = 'pending';
    this.scheduleAutoSave(600);
  }

  /**
   * Tunggu sampai tidak ada upload gambar yang berjalan.
   * Dipakai `flushPendingAutoSave()` agar draft yang disimpan saat modal ditutup
   * sudah memuat URL server, bukan preview base64 / `url: ''`.
   * `timeoutMs` menjaga agar penutupan modal tidak menggantung bila jaringan macet.
   */
  private async waitForUploads(timeoutMs = 20000): Promise<void> {
    const deadline = Date.now() + timeoutMs;

    while (this.uploadInFlight > 0 && !this.destroyed && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 150));
    }
  }

  private scheduleAutoSave(delay: number): void {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
    }

    this.autoSaveTimer = setTimeout(() => {
      this.autoSaveTimer = null;
      void this.runAutoSave();
    }, delay);
  }

  private async runAutoSave(): Promise<void> {
    if (this.destroyed) {
      return;
    }

    // Jangan menimpa request yang sedang berjalan; ulangi sebentar lagi.
    if (this.saving || this.publishing || this.loading) {
      this.scheduleAutoSave(800);
      return;
    }

    this.autoSaveState = 'saving';
    const saved = await this.saveDraft({ silent: true });

    if (this.destroyed) {
      return;
    }

    this.autoSaveState = saved ? 'saved' : 'idle';

    if (saved) {
      if (this.autoSaveStateTimer) {
        clearTimeout(this.autoSaveStateTimer);
      }

      this.autoSaveStateTimer = setTimeout(() => {
        this.autoSaveStateTimer = null;
        if (this.autoSaveState === 'saved') {
          this.autoSaveState = 'idle';
        }
      }, 2500);
    }
  }

  /** Simpan draft yang masih tertunda (dipanggil parent sebelum menutup modal). */
  async flushPendingAutoSave(): Promise<void> {
    // Jangan simpan draft selama upload gambar berjalan: blok Image belum memuat
    // URL server (masih preview base64 / url kosong). Tunggu dulu, baru simpan.
    if (this.uploadInFlight > 0) {
      await this.waitForUploads();
    }

    if (!this.autoSaveTimer) {
      return;
    }

    clearTimeout(this.autoSaveTimer);
    this.autoSaveTimer = null;

    if (this.autoSaveState === 'pending') {
      await this.runAutoSave();
    }
  }

  private clearAutoSaveTimers(): void {
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }

    if (this.autoSaveStateTimer) {
      clearTimeout(this.autoSaveStateTimer);
      this.autoSaveStateTimer = null;
    }
  }

  private async readEditorData(): Promise<any | null> {
    if (!this.editor) {
      return null;
    }

    try {
      return await this.editor.save();
    } catch {
      this.errorMessage = 'Gagal membaca data editor.';
      return null;
    }
  }

  /**
   * Simpan draft JSON ke server.
   * @param options.silent true = dipakai autosave (tanpa pesan sukses, error tetap tampil).
   */
  async saveDraft(options?: { silent?: boolean }): Promise<any | null> {
    const silent = options?.silent === true;

    if (!this.ticketId || this.loading || this.saving || this.publishing) {
      return null;
    }

    // Draft tidak boleh disimpan selama upload gambar berjalan (lihat handleEditorChange).
    if (this.uploadInFlight > 0) {
      this.autoSaveDeferred = true;
      return null;
    }

    const data = await this.readEditorData();

    if (!data) {
      return null;
    }

    this.saving = true;

    if (!silent) {
      this.errorMessage = '';
      this.successMessage = '';
    }

    try {
      const response = await firstValueFrom(
        this.apiService.put(`/ticket/${this.ticketId}/content/${this.field}`, { json: data }),
      );
      const result: RichContentResponse | null = response?.data ?? null;

      if (result) {
        this.draftJson = result.json ?? data;
        this.serverHtml = result.html || this.serverHtml;
        this.publishedFlag = !!result.published;
        this.publishedDate = result.publishedDate || null;
      }

      if (!silent) {
        this.successMessage = 'Draft tersimpan.';
      }

      this.draftSaved.emit({ field: this.field, json: data });
      return data;
    } catch (error: any) {
      this.errorMessage = error?.error?.message || 'Gagal menyimpan draft.';
      return null;
    } finally {
      this.saving = false;
    }
  }

  async publish(): Promise<void> {
    if (!this.ticketId || this.publishing) {
      return;
    }

    // Publish membaca draft dari server — kalau ada gambar yang masih diunggah,
    // blok Image belum punya URL final.
    if (this.uploadInFlight > 0) {
      this.errorMessage = 'Tunggu upload gambar selesai sebelum publish.';
      return;
    }

    // Perubahan yang belum ter-autosave tetap disimpan sebelum publish.
    if (this.autoSaveTimer) {
      clearTimeout(this.autoSaveTimer);
      this.autoSaveTimer = null;
    }

    const data = await this.saveDraft({ silent: true });

    if (!data) {
      return;
    }

    this.publishing = true;
    this.errorMessage = '';
    this.successMessage = '';

    try {
      const response = await firstValueFrom(
        this.apiService.post(`/ticket/${this.ticketId}/content/${this.field}/publish`, {}),
      );
      const result: RichContentResponse | null = response?.data ?? null;
      const html = result?.html || '';

      this.serverHtml = html;
      this.publishedFlag = !!result?.published;
      this.publishedDate = result?.publishedDate || null;
      this.successMessage = 'Konten berhasil dipublish.';

      if (this.autoSaveStateTimer) {
        clearTimeout(this.autoSaveStateTimer);
        this.autoSaveStateTimer = null;
      }
      this.autoSaveState = 'idle';

      this.published.emit({ field: this.field, json: data, html });
    } catch (error: any) {
      this.errorMessage = error?.error?.message || 'Gagal publish konten.';
    } finally {
      this.publishing = false;
    }
  }

  // ------------------------------------------------------ paste dari clipboard
  // Editor.js hanya memproses paste file bila MIME-nya cocok dengan
  // `pasteConfig.files` milik Image tool (`image/*`). Clipboard yang mengirim
  // `type` kosong (mis. dari aplikasi screenshot tertentu) berakhir tanpa blok
  // apa pun — "silent no-op". Kasus itu ditangani sendiri oleh listener capture
  // di bawah; fase capture dipilih agar berjalan sebelum listener Editor.js
  // (yang dipasang di elemen holder, fase bubble).

  private attachPasteFallback(): void {
    if (this.pasteFallbackAttached) {
      return;
    }

    document.addEventListener('paste', this.handlePasteCapture, true);
    this.pasteFallbackAttached = true;
  }

  private detachPasteFallback(): void {
    if (!this.pasteFallbackAttached) {
      return;
    }

    document.removeEventListener('paste', this.handlePasteCapture, true);
    this.pasteFallbackAttached = false;
  }

  private readonly handlePasteCapture = (event: ClipboardEvent): void => {
    if (!this.editable || this.destroyed || !this.editorReady || !this.holder) {
      return;
    }

    const target = event.target as Node | null;

    // Abaikan paste di luar editor ini: listener dipasang di `document`, dan satu
    // modal bisa berisi lebih dari satu editor.
    if (!target || !this.holder.nativeElement.contains(target)) {
      return;
    }

    const files = this.readClipboardFiles(event.clipboardData);

    if (!files.length) {
      return;
    }

    // MIME sudah jelas gambar → biarkan Editor.js (preview + preloader bawaan tool).
    if (files.every((file) => /^image\//i.test(file.type || ''))) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();
    void this.insertPastedImages(files);
  };

  private readClipboardFiles(data: DataTransfer | null): File[] {
    if (!data) {
      return [];
    }

    const files = Array.from(data.files || []);

    if (files.length) {
      return files;
    }

    // Sebagian aplikasi hanya mengisi `items`, bukan `files`.
    return Array.from(data.items || [])
      .filter((item) => item.kind === 'file')
      .map((item) => item.getAsFile())
      .filter((file): file is File => !!file);
  }

  /** Unggah gambar hasil paste, lalu sisipkan blok Image (berurutan). */
  private async insertPastedImages(files: File[]): Promise<void> {
    for (const file of files) {
      const result = await this.uploadImage(file, file.name);

      if (result.success === 1 && result.file?.url) {
        this.insertImageBlock(result.file.url);
      }
    }
  }

  private insertImageBlock(url: string): void {
    if (!this.editor) {
      return;
    }

    try {
      this.editor.blocks.insert('image', {
        file: { url },
        caption: '',
        withBorder: false,
        stretched: false,
        withBackground: false,
      });
    } catch {
      this.errorMessage = 'Gagal menyisipkan gambar ke editor.';
    }
  }

  // ------------------------------------------------------------------ gambar
  // Uploader kustom untuk blok Image (`@editorjs/image`).
  //
  // File SELALU dikirim ke backend (`POST /ticket/:id/content/:field/image`,
  // multipart field name "image") sehingga tersimpan di `server/uploads` dan
  // draft JSON hanya berisi URL. Base64 JANGAN disimpan di draft: JSON membengkak
  // dan sanitizer server membuang `src` data URL saat publish.

  /** MIME gambar yang diterima server (`server/middlewares/upload.middleware.js`). */
  private static readonly IMAGE_EXT_BY_MIME: Record<string, string> = {
    'image/png': 'png',
    'image/jpeg': 'jpg',
    'image/gif': 'gif',
    'image/webp': 'webp',
  };

  /**
   * Objek uploader yang diberikan ke `buildEditorTools()`.
   *
   * Kedua method berupa arrow function (bukan method `this`) karena Image tool
   * memanggil `uploadByFile` secara **detached** di jalur pilih-file
   * (`const r = uploader.uploadByFile; r(file)`) — `this` akan hilang bila memakai
   * method biasa.
   */
  private buildImageUploader(): EditorImageUploader {
    return {
      uploadByFile: (file: File | Blob) => this.uploadImage(file),
      uploadByUrl: (url: string) => this.uploadImageFromUrl(url),
    };
  }

  /**
   * Upload satu gambar ke backend.
   * @param fileNameHint nama file pengganti (untuk blob hasil paste/clipboard).
   */
  private async uploadImage(file: File | Blob, fileNameHint?: string): Promise<EditorImageUploadResult> {
    if (!this.ticketId) {
      return { success: 0, message: 'Ticket belum terbaca.' };
    }

    const prepared = await this.prepareImageFile(file, fileNameHint);

    if (!prepared) {
      this.errorMessage = 'Format gambar tidak dikenali. Gunakan PNG, JPG, GIF, atau WEBP.';
      return { success: 0, message: this.errorMessage };
    }

    const formData = new FormData();
    // Nama file wajib berisi ekstensi: server memakai `path.extname()` untuk
    // menentukan nama simpan + `Content-Type` saat file disajikan.
    formData.append('image', prepared.blob, prepared.fileName);

    this.uploadInFlight += 1;

    try {
      // `HttpClient` langsung (bukan ApiService) karena body berupa FormData;
      // interceptor auth tetap menempelkan bearer token.
      const response = await firstValueFrom(
        this.http.post<any>(
          `${environment.apiBaseUrl}/ticket/${this.ticketId}/content/${this.field}/image`,
          formData,
        ),
      );
      const url: string = response?.data?.url || '';

      if (!url) {
        this.errorMessage = 'Server tidak mengembalikan URL gambar.';
        return { success: 0, message: this.errorMessage };
      }

      this.errorMessage = '';
      return { success: 1, file: { url } };
    } catch (error: any) {
      // Tampilkan sebab asli: 413 (lebih dari 5MB), 400 (tipe/field salah), 401 (token).
      this.errorMessage = error?.error?.message || 'Gagal mengunggah gambar.';
      return { success: 0, message: this.errorMessage };
    } finally {
      this.uploadInFlight = Math.max(0, this.uploadInFlight - 1);

      if (this.uploadInFlight === 0) {
        this.resumeAutoSaveAfterUpload();
      }
    }
  }

  /**
   * Handler `uploadByUrl` milik Image tool — dipanggil untuk `<img src="...">`
   * hasil paste dan untuk URL gambar yang diketik di teks.
   *
   * - `data:` / `blob:` : gambarnya benar-benar ada di clipboard → unggah ke server.
   * - `http(s)`         : biarkan hotlink. Backend tidak boleh menarik URL sembarang
   *   (risiko SSRF), dan fetch lintas origin dari browser akan gagal karena CORS.
   */
  private async uploadImageFromUrl(url: string): Promise<EditorImageUploadResult> {
    const source = (url || '').trim();

    if (!source) {
      return { success: 0 };
    }

    if (/^(data|blob):/i.test(source)) {
      try {
        const blob = await (await fetch(source)).blob();
        const ext = RichContentEditorComponent.IMAGE_EXT_BY_MIME[blob.type.toLowerCase()] || 'png';

        return await this.uploadImage(blob, `paste-${Date.now()}.${ext}`);
      } catch {
        this.errorMessage = 'Gagal membaca gambar hasil paste.';
        return { success: 0, message: this.errorMessage };
      }
    }

    return { success: 1, file: { url: source } };
  }

  /**
   * Normalisasi blob sebelum dikirim: MIME + nama file harus pasti.
   * Clipboard dari beberapa aplikasi mengirim `type` kosong, padahal server
   * menentukan nama simpan dari ekstensi file. Tipe dideteksi dari magic bytes
   * (cara yang sama dipakai `editor-test/server.js`).
   */
  private async prepareImageFile(
    file: File | Blob,
    fileNameHint?: string,
  ): Promise<{ blob: Blob; fileName: string } | null> {
    const originalName = (fileNameHint || (file as File).name || '').trim();
    const declaredExt = RichContentEditorComponent.IMAGE_EXT_BY_MIME[(file.type || '').toLowerCase()];

    if (declaredExt) {
      return { blob: file, fileName: this.withExtension(originalName, declaredExt) };
    }

    const detected = await this.detectImageType(file);

    if (!detected) {
      return null;
    }

    // `slice()` dipakai (bukan `new File`) agar blob mendapat MIME yang benar
    // tanpa bergantung pada dukungan konstruktor `File`.
    return {
      blob: file.slice(0, file.size, detected.mime),
      fileName: this.withExtension(originalName, detected.ext),
    };
  }

  /** Deteksi format gambar dari 16 byte pertama (PNG/JPEG/GIF/WEBP). */
  private async detectImageType(file: Blob): Promise<{ mime: string; ext: string } | null> {
    try {
      const head = new Uint8Array(await file.slice(0, 16).arrayBuffer());
      const startsWith = (bytes: number[], offset = 0): boolean =>
        bytes.every((byte, index) => head[offset + index] === byte);

      if (startsWith([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) {
        return { mime: 'image/png', ext: 'png' };
      }
      if (startsWith([0xff, 0xd8, 0xff])) {
        return { mime: 'image/jpeg', ext: 'jpg' };
      }
      if (startsWith([0x47, 0x49, 0x46, 0x38])) {
        return { mime: 'image/gif', ext: 'gif' };
      }
      // WEBP: "RIFF" + 4 byte ukuran berkas + "WEBP".
      if (startsWith([0x52, 0x49, 0x46, 0x46]) && startsWith([0x57, 0x45, 0x42, 0x50], 8)) {
        return { mime: 'image/webp', ext: 'webp' };
      }

      // SVG (berbasis teks) sengaja tidak diterima — server menolaknya (XSS).
      return null;
    } catch {
      return null;
    }
  }

  /** Pastikan nama file punya ekstensi gambar. */
  private withExtension(name: string, ext: string): string {
    const base = (name || 'image').replace(/[\\/]/g, '-');

    return /\.[a-z0-9]+$/i.test(base) ? base : `${base}.${ext}`;
  }
}

