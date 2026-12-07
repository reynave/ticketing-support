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

    const uploader: EditorImageUploader = {
      uploadByFile: (file: File) => this.uploadImage(file),
      uploadByUrl: (url: string) => Promise.resolve({ success: 1, file: { url } }),
    };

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

    this.autoSaveState = 'pending';
    this.scheduleAutoSave(Math.max(500, this.autoSaveDelay));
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

  private uploadImage(file: File): Promise<EditorImageUploadResult> {
    const formData = new FormData();
    formData.append('image', file);

    return firstValueFrom(
      this.http.post<any>(
        `${environment.apiBaseUrl}/ticket/${this.ticketId}/content/${this.field}/image`,
        formData,
      ),
    )
      .then((response) => {
        const url: string = response?.data?.url || '';

        if (!url) {
          return { success: 0 };
        }

        return { success: 1, file: { url } };
      })
      .catch(() => ({ success: 0 }));
  }
}

