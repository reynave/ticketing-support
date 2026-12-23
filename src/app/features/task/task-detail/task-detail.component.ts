import { CommonModule } from '@angular/common';
import {
  Component,
  HostListener,
  OnDestroy,
  OnInit,
  inject,
} from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import { FormsModule, NgForm } from '@angular/forms';
import { filter, firstValueFrom, map } from 'rxjs';
import { Editor, NgxEditorModule, Toolbar } from 'ngx-editor';
import { UploadService } from './upload.service';
import { ApiService } from '../../../core/services/api.service';
import {
  ModalDismissReasons,
  NgbDateStruct,
  NgbDatepickerModule,
  NgbModal,
  NgbToastModule,
} from '@ng-bootstrap/ng-bootstrap';
import { UploadedFile, UploadResponse } from './upload.model';
import { HttpClient, HttpEventType } from '@angular/common/http';
import {
  RichContentEditorComponent,
  RichContentField,
  RichContentPublishedEvent,
} from '../../../shared/ui/rich-content-editor/rich-content-editor.component';
interface UploadRow {
  files: File[];
  previews: string[];
}
import { environment } from './../../../../environments/environment';
import { AuthService } from '../../../core/services/auth.service';
import { SocketNotificationService } from '../../../core/services/socket-notification.service';
@Component({
  selector: 'app-task-detail',
  standalone: true,
  imports: [
    CommonModule,
    FormsModule,
    NgxEditorModule,
    NgbDatepickerModule,
    NgbToastModule,
    RouterLink,
    RichContentEditorComponent,
  ],
  templateUrl: './task-detail.component.html',
  styleUrl: './task-detail.component.css',
})
export class TaskDetailComponent implements OnInit, OnDestroy {
  // Listens for Ctrl + S globally on the document
  @HostListener('document:keydown.control.s', ['$event'])
  onKeydownHandler(event: KeyboardEvent) {
    event.preventDefault(); // Stops the browser's default Save Page dialog
    console.log('Ctrl + S pressed');
    this.saveTask(); // Calls your custom function
  }

  private readonly authService = inject(AuthService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly apiService = inject(ApiService);

  private readonly uploadService = inject(UploadService);
  private readonly http = inject(HttpClient);
  private modalService = inject(NgbModal);
  private readonly socketNotificationService: any = inject(
    SocketNotificationService,
  );

  readonly moduleId = 5005;

  get canAccessPage(): boolean {
    return this.authService.hasPermission(this.moduleId, 'r');
  }

  get canUpdate(): boolean {
    return this.authService.hasPermission(this.moduleId, 'u');
  }

  get canDelete(): boolean {
    return this.authService.hasPermission(this.moduleId, 'd');
  }

  // ticketStatusId >= 900 = CLOSE / CANCEL -> task tidak boleh diubah lagi
  get isTaskClosed(): boolean {
    return Number(this.task?.ticketStatusId ?? 0) >= 900;
  }

  // Module (productChildId) hanya boleh diubah bila task belum terhubung ke
  // issue/case, yaitu issueNo masih kosong ('') atau null.
  get canEditModule(): boolean {
    const issueNo = this.task?.issueNo;
    return issueNo === null || issueNo === undefined || String(issueNo).trim() === '';
  }

  editor3: any = null;

  toolbar: Toolbar = [
    ['bold', 'italic'],
    ['underline', 'strike'],
    ['code', 'blockquote'],
    ['ordered_list', 'bullet_list'],
    [{ heading: ['h1', 'h2', 'h3', 'h4', 'h5', 'h6'] }],
    ['link', 'image'],
    ['text_color', 'background_color'],
    ['align_left', 'align_center', 'align_right', 'align_justify'],
  ];
  readonly taskTypeId = 1;
  ticketStatusOptions: any = [];

  taskId = '';
  task: any = null;
  projects: any[] = [];
  internalUsers: any[] = [];

  loading = false;
  loadingOptions = false;
  saving = false;
  deleting = false;

  formMode: 'view' | 'edit' = 'view';
  message = '';

  errorMessage: string | null = null;

  // Checklist
  checklist: any[] = [];
  loadingChecklist = false;
  checklistSaving = false;
  newParentDescription = '';
  newChildDescription = '';
  addChildParentId: number | null = null;
  draggedChecklistItem: any = null;

  taskLogs: any = [];
  formModel: any = this.defaultForm();

  dataTemplate: { name: string; description: string; version: string } = {
    name: '',
    description: '',
    version: '',
  };
  templateSaving = false;
  templateError = '';
  templateModalRef: any = null;

  descriptionModalRef: any = null;
  taskSolutionModalRef: any = null;

  descriptionLog: string = '';
  starDateTime = {
    year: new Date().getFullYear(),
    month: new Date().getMonth() + 1,
    day: new Date().getDate(),
  };
  closeDateTime: NgbDateStruct | null = null;
  starTime: string = '';
  closeTime: string = '';

  rows: UploadRow[] = [{ files: [], previews: [] }];
  uploadedFiles: UploadedFile[] = [];
  progress = 0;
  isUploading = false;

  logId: number = 0;

  replyLog: any = {
    id: 0,
    description: '',
  };
  ticketStatusId: number = 0;
  assignTo: string = '';
  me: any = {};
  projectId: string = '';
  ticketCategoryOptions: any = [];
  // Opsi Module = product child (parentId = product name / project.productId)
  productChildOptions: any[] = [];
  ngOnInit(): void {
    if (!this.canAccessPage) {
      return;
    }

    this.me = this.authService.decodeToken();
    this.editor3 = new Editor();
    this.taskId = String(this.route.snapshot.paramMap.get('id') || '').trim();

    if (!this.taskId) {
      void this.router.navigate(['/tasks']);
      return;
    }

    this.loadTaskDetail();
    this.loadTaskDetailLog();
    this.loadChecklist();
  }
  ngOnDestroy(): void {
    this.editor3.destroy();
  }
  goBack(): void {
    history.back();
  }

  get checklistParents(): any[] {
    return this.checklist.filter((item) => Number(item.ticketChecklistId) === 0);
  }

  childrenOf(parentId: number): any[] {
    return this.checklist.filter((item) => Number(item.ticketChecklistId) === Number(parentId));
  }

  loadChecklist(): void {
    if (!this.taskId) {
      return;
    }

    this.loadingChecklist = true;
    this.apiService.get(`/checklist/${this.taskId}`).subscribe({
      next: (response) => {
        this.loadingChecklist = false;
        this.checklist = Array.isArray(response?.data) ? response.data : [];
      },
      error: () => {
        this.loadingChecklist = false;
        this.checklist = [];
      },
    });
  }

  addParentChecklist(): void {
    const description = this.newParentDescription.trim();

    if (!description || !this.taskId || this.checklistSaving || this.isTaskClosed) {
      return;
    }

    this.checklistSaving = true;
    this.apiService
      .post('/checklist', { ticketId: this.taskId, ticketChecklistId: 0, description })
      .subscribe({
        next: () => {
          this.checklistSaving = false;
          this.newParentDescription = '';
          this.loadChecklist();
        },
        error: (error) => {
          this.checklistSaving = false;
          this.errorMessage = error?.error?.message || 'Failed to add checklist.';
        },
      });
  }

  startAddChild(parent: any): void {
    if (this.isTaskClosed) {
      return;
    }

    this.addChildParentId = Number(parent.id);
    this.newChildDescription = '';
  }

  cancelAddChild(): void {
    this.addChildParentId = null;
    this.newChildDescription = '';
  }

  addChildChecklist(parent: any): void {
    const description = this.newChildDescription.trim();

    if (!description || !this.taskId || this.checklistSaving || this.isTaskClosed) {
      return;
    }

    this.checklistSaving = true;
    this.apiService
      .post('/checklist', { ticketId: this.taskId, ticketChecklistId: Number(parent.id), description })
      .subscribe({
        next: () => {
          this.checklistSaving = false;
          this.addChildParentId = null;
          this.newChildDescription = '';
          this.loadChecklist();
        },
        error: (error) => {
          this.checklistSaving = false;
          this.errorMessage = error?.error?.message || 'Failed to add checklist.';
        },
      });
  }

  toggleChecklistItem(item: any): void {
    if (this.isTaskClosed) {
      return;
    }

    const nextStatus = Number(item.status) === 1 ? 0 : 1;
    item.status = nextStatus;

    this.apiService.put(`/checklist/${item.id}`, { status: nextStatus }).subscribe({
      next: (response) => {
        item.status = response?.data?.status ?? nextStatus;
      },
      error: (error) => {
        item.status = nextStatus === 1 ? 0 : 1;
        this.errorMessage = error?.error?.message || 'Failed to update checklist.';
      },
    });
  }

  updateChecklistDescription(item: any): void {
    if (this.isTaskClosed) {
      this.loadChecklist();
      return;
    }

    const description = String(item.description || '').trim();

    if (!description) {
      this.loadChecklist();
      return;
    }

    this.apiService.put(`/checklist/${item.id}`, { description }).subscribe({
      next: () => {
        // description updated locally already
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || 'Failed to update checklist.';
        this.loadChecklist();
      },
    });
  }

  deleteChecklistItem(item: any): void {
    if (this.isTaskClosed) {
      return;
    }

    const label = Number(item.ticketChecklistId) === 0 ? 'this item and its sub-items' : 'this item';
    const confirmed = confirm(`Delete ${label}?`);

    if (!confirmed) {
      return;
    }

    this.apiService.delete(`/checklist/${item.id}`).subscribe({
      next: () => this.loadChecklist(),
      error: (error) => {
        this.errorMessage = error?.error?.message || 'Failed to delete checklist.';
      },
    });
  }

  scrollToChecklist(): void {
    const el = document.getElementById('task-checklist-section');
    el?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }

  onChecklistDragStart(item: any, event: DragEvent): void {
    if (this.isTaskClosed) {
      return;
    }

    this.draggedChecklistItem = item;
    event.dataTransfer?.setData('text/plain', String(item.id));

    if (event.dataTransfer) {
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  onChecklistDragOver(event: DragEvent): void {
    event.preventDefault();

    if (event.dataTransfer) {
      event.dataTransfer.dropEffect = 'move';
    }
  }

  checklistDragEnd(): void {
    this.draggedChecklistItem = null;
  }

  onChecklistDrop(target: any, group: any[], event: DragEvent): void {
    event.preventDefault();
    const source = this.draggedChecklistItem;
    this.draggedChecklistItem = null;

    if (!source || Number(source.id) === Number(target.id)) {
      return;
    }

    const sourceIdx = group.findIndex((item) => Number(item.id) === Number(source.id));
    const targetIdx = group.findIndex((item) => Number(item.id) === Number(target.id));

    if (sourceIdx < 0 || targetIdx < 0) {
      return;
    }

    const reordered = [...group];
    reordered.splice(sourceIdx, 1);
    reordered.splice(targetIdx, 0, source);

    reordered.forEach((item, index) => {
      item.sorting = index + 1;
    });

    this.checklist.sort((a, b) => this.compareChecklistItems(a, b));

    const items = reordered.map((item) => ({
      id: item.id,
      sorting: item.sorting,
    }));

    this.apiService.put('/checklist/reorder', { items }).subscribe({
      next: () => {
        // reordered optimistically
      },
      error: (error) => {
        this.errorMessage = error?.error?.message || 'Failed to reorder checklist.';
        this.loadChecklist();
      },
    });
  }

  private compareChecklistItems(a: any, b: any): number {
    const parentDiff = Number(a.ticketChecklistId) - Number(b.ticketChecklistId);

    if (parentDiff !== 0) {
      return parentDiff;
    }

    const sortingDiff = Number(a.sorting) - Number(b.sorting);

    if (sortingDiff !== 0) {
      return sortingDiff;
    }

    return Number(a.id) - Number(b.id);
  }

  convertToTemplate(content: any): void {
    if (!this.task) {
      return;
    }

    const today = new Date();
    const version =
      today.getFullYear() +
      String(today.getMonth() + 1).padStart(2, '0') +
      String(today.getDate()).padStart(2, '0');

    this.dataTemplate = {
      name: '',
      description: this.task?.description || '',
      version,
    };
    this.templateError = '';
    this.templateModalRef = this.modalService.open(content, {
      centered: true,
      backdrop: 'static',
      keyboard: false,
    });
  }

  closeTemplateModal(): void {
    this.templateModalRef?.close();
    this.templateModalRef = null;
    this.templateError = '';
  }

  submitTemplate(form: NgForm): void {
    if (form.invalid || this.templateSaving || !this.taskId) {
      return;
    }

    const payload = {
      name: this.dataTemplate.name.trim(),
      description: this.dataTemplate.description.trim(),
      version: this.dataTemplate.version.trim(),
      tempateType: 'task',
      json: JSON.stringify({
        taskId: this.taskId,
        taskTitle: this.task?.title || '',
        task: this.task,
      }),
      presence: 1,
    };

    this.templateSaving = true;
    this.templateError = '';
    this.apiService.post('/template', payload).subscribe({
      next: (response) => {
        this.templateSaving = false;
        this.closeTemplateModal();
        this.message = response?.message || 'Template created.';
        this.errorMessage = '';
      },
      error: (error) => {
        this.templateSaving = false;
        this.templateError =
          error?.error?.message || 'Failed to create template.';
      },
    });
  }
actualCompletionDate : string = '';
  loadTaskDetail(): void {
    this.loading = true;
    this.errorMessage = '';

    this.apiService.get(`/ticket/${this.taskId}`).subscribe({
      next: (response) => {
        console.log(response);
        this.actualCompletionDate = response?.data?.actualCompletionDate || '';
        this.loading = false;
        this.task = response?.data || null;
        this.ticketStatusId = this.task.ticketStatusId;
        this.assignTo = this.task.assignTo;
        this.projectId = this.task.projectId;
        if (Number(this.task?.ticketTypeId) !== this.taskTypeId) {
          this.task = null;
          this.errorMessage = 'Data ini bukan task (ticketTypeId bukan 1).';
          return;
        }

        this.populateFormFromTask();

        this.loadOptions();
      },
      error: (error) => {
        this.loading = false;
        this.task = null;
        this.errorMessage =
          error?.error?.message || 'Failed to load task detail.';
      },
    });
  }
  loadTaskDetailLog(): void {
    this.loading = true;
    this.errorMessage = '';

    this.apiService.get(`/ticket/${this.taskId}/logs`).subscribe({
      next: (response) => {
        this.loading = false;
        this.taskLogs = response?.data || [];
      },
      error: (error) => {
        this.loading = false;
        this.task = null;
        this.errorMessage =
          error?.error?.message || 'Failed to load task detail.';
      },
    });
  }

  open(content: any, log: any = []): void {
    const today = new Date();

    this.starDateTime = {
      year: today.getFullYear(),
      month: today.getMonth() + 1,
      day: today.getDate(),
    };

    this.closeDateTime = {
      year: today.getFullYear(),
      month: today.getMonth() + 1,
      day: today.getDate(),
    };

    this.starTime = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes()).padStart(2, '0')}`;
    this.closeTime = `${String(today.getHours()).padStart(2, '0')}:${String(today.getMinutes() + 1).padStart(2, '0')}`;

    if (log.id != 0) {
      this.replyLog.id = log.id;
      this.replyLog.description = log.description;
    } else {
      this.replyLog = {
        id: 0,
        description: '',
      };
    }

    this.modalService.open(content, { size: 'lg' }).result.then(
      (result) => {
        //this.closeResult = `Closed with: ${result}`;
      },
      (reason) => {
        //this.closeResult = `Dismissed ${this.getDismissReason(reason)}`;
      },
    );
  }

  async loadOptions(): Promise<void> {
    this.loadingOptions = true;

    try {
      const [projectResponse, ticketCategoryResponse, ticketStatusResponse] =
        await Promise.all([
          firstValueFrom(
            this.apiService.get('/project', { status: 1, id: this.projectId }),
          ),
          // firstValueFrom(
          //   this.apiService.get('/user', { presence: 1, status: 1 }),
          // ),
          firstValueFrom(
            this.apiService.get('/ticket-categories', {
              presence: 1,
              status: 1,
              parentId: this.task?.ticketCategoriesParentId,
            }),
          ),
          firstValueFrom(
            this.apiService.get('/master/status/task', { presence: 1 }),
          ),
        ]);
      this.ticketStatusOptions = Array.isArray(ticketStatusResponse?.data)
        ? ticketStatusResponse.data
        : [];
      this.ticketCategoryOptions = Array.isArray(ticketCategoryResponse?.data)
        ? ticketCategoryResponse.data
        : [];

      this.projects = Array.isArray(projectResponse?.data)
        ? projectResponse.data
        : [];

      this.internalUsers = Array.isArray(projectResponse?.data[0]?.users)
        ? projectResponse.data[0].users
        : [];

      // Opsi Module diambil dari relasi product name -> product child,
      // yaitu project.productId sebagai parentId pada master product.
      const productNameId = Number(projectResponse?.data[0]?.productId ?? 0);

      if (productNameId > 0) {
        const moduleResponse = await firstValueFrom(
          this.apiService.get('/product-master', {
            status: 1,
            parentId: productNameId,
          }),
        );
        this.productChildOptions = Array.isArray(moduleResponse?.data)
          ? moduleResponse.data
          : [];
      } else {
        this.productChildOptions = [];
      }
    } catch {
      this.projects = [];
      this.internalUsers = [];
      this.ticketStatusOptions = [];
      this.ticketCategoryOptions = [];
      this.productChildOptions = [];
    } finally {
      this.loadingOptions = false;
    }
  }

  /** true bila id module ada di daftar opsi (untuk opsi fallback saat module non-aktif). */
  hasModuleOption(id: unknown): boolean {
    const value = String(id ?? '').trim();

    if (!value) {
      return false;
    }

    return this.productChildOptions.some((item) => String(item?.id) === value);
  }

  private moduleNameById(id: unknown): string {
    const value = String(id ?? '').trim();
    const found = this.productChildOptions.find((item) => String(item?.id) === value);

    return String(found?.name || '');
  }

  /** Sinkronkan Module pada `task` lokal setelah PUT /ticket/:id berhasil. */
  private syncTaskModule(productChildId: string): void {
    if (!this.task) {
      return;
    }

    const moduleName = this.moduleNameById(productChildId);
    this.task.productChildId = productChildId;
    this.task.productChildName = moduleName || this.task.productChildName || '';
  }

  userOptionLabel(row: any): string {
    const firstName = String(row?.firstName || '').trim();
    const lastName = String(row?.lastName || '').trim();
    const fullName = `${firstName} ${lastName}`.trim();
    const email = String(row?.email || '').trim();

    if (fullName && email) {
      return `${fullName} (${email})`;
    }

    if (fullName) {
      return fullName;
    }

    if (email) {
      return email;
    }

    return String(row?.id || '-');
  }

  startEdit(): void {
    if (!this.task || !this.canUpdate || this.isTaskClosed) {
      return;
    }

    this.formMode = 'edit';
    this.populateFormFromTask();
    this.message = '';
    this.errorMessage = '';
  }

  cancelEdit(): void {
    this.formMode = 'view';
    this.populateFormFromTask();
    this.errorMessage = '';
  }

  onStatusChange(event: Event): void {
    const value = (event.target as HTMLSelectElement).value;
    console.log('selected value:', value);
    console.log('dari ngModel:', this.formModel.ticketStatusId);
  }

  onContentPublished(field: RichContentField, event: RichContentPublishedEvent): void {
    const html = String(event?.html || '');

    // Kolom lama (description/taskSolution) sekarang berisi HTML publish.
    // Simpan nilainya di formModel agar legacy PUT /ticket/:id tidak menimpanya
    // dengan string kosong saat field lain disimpan.
    if (field === 'description') {
      this.formModel.description = html;
      if (this.task) {
        this.task.description = html;
      }
    } else {
      this.formModel.taskSolution = html;
      if (this.task) {
        this.task.taskSolution = html;
      }
    }

    this.message = 'Content published.';
  }

  /** true bila kolom `description` (HTML publish) sudah berisi konten. */
  get hasPublishedDescription(): boolean {
    return String(this.formModel?.description || '').trim().length > 0;
  }

  /** true bila kolom `taskSolution` (HTML publish) sudah berisi konten. */
  get hasPublishedTaskSolution(): boolean {
    return String(this.formModel?.taskSolution || '').trim().length > 0;
  }

  // ------------------------------------------------------- rich content modal
  // Description & Task Solution: halaman hanya menampilkan HTML publish,
  // sedangkan editor Editor.js ada di modal (draft autosave + tombol Publish).

  private get hasOpenContentModal(): boolean {
    return !!this.descriptionModalRef || !!this.taskSolutionModalRef;
  }

  private openRichContentModal(content: any): any {
    const modalRef = this.modalService.open(content, {
      size: 'xl',
      scrollable: true,
      // Tinggi dialog 95% layar + body scroll: style global di src/styles.css
      // (.modal-dialog.rich-content-modal-dialog), karena .modal-dialog dibuat
      // oleh ng-bootstrap di luar komponen ini.
      modalDialogClass: 'rich-content-modal-dialog',
      backdrop: 'static',
      keyboard: false,
    });

    const release = () => this.releaseRichContentModalRef(modalRef);
    modalRef.result.then(release, release);

    return modalRef;
  }

  private releaseRichContentModalRef(modalRef: any): void {
    if (this.descriptionModalRef === modalRef) {
      this.descriptionModalRef = null;
    }

    if (this.taskSolutionModalRef === modalRef) {
      this.taskSolutionModalRef = null;
    }
  }

  /** Tutup modal setelah draft yang tertunda ikut disimpan. */
  private async closeRichContentModal(
    modal: any,
    editor?: RichContentEditorComponent,
  ): Promise<void> {
    try {
      await editor?.flushPendingAutoSave();
    } finally {
      modal?.close('closed');
    }
  }

  /** Publish dipicu dari footer modal; modal ditutup oleh `on*Published`. */
  private publishRichContent(editor?: RichContentEditorComponent): void {
    if (!editor || !this.canUpdate || this.isTaskClosed) {
      return;
    }

    void editor.publish();
  }

  private handleContentModalPublished(
    field: RichContentField,
    event: RichContentPublishedEvent,
    modal: any,
  ): void {
    this.onContentPublished(field, event);
    modal?.close('published');
  }

  /**
   * Description di halaman hanya menampilkan HTML publish.
   * Klik preview membuka modal editor (draft di-autosave, publish manual).
   */
  openDescriptionEditor(content: any): void {
    if (this.hasOpenContentModal || !this.task || !this.canUpdate || this.isTaskClosed) {
      return;
    }

    this.descriptionModalRef = this.openRichContentModal(content);
  }

  async closeDescriptionEditor(
    modal: any,
    editor?: RichContentEditorComponent,
  ): Promise<void> {
    await this.closeRichContentModal(modal, editor);
    this.descriptionModalRef = null;
  }

  publishDescription(editor?: RichContentEditorComponent): void {
    this.publishRichContent(editor);
  }

  onDescriptionPublished(event: RichContentPublishedEvent, modal: any): void {
    this.handleContentModalPublished('description', event, modal);
    this.descriptionModalRef = null;
  }

  /** Task Solution memakai pola yang sama dengan Description. */
  openTaskSolutionEditor(content: any): void {
    if (this.hasOpenContentModal || !this.task || !this.canUpdate || this.isTaskClosed) {
      return;
    }

    this.taskSolutionModalRef = this.openRichContentModal(content);
  }

  async closeTaskSolutionEditor(
    modal: any,
    editor?: RichContentEditorComponent,
  ): Promise<void> {
    await this.closeRichContentModal(modal, editor);
    this.taskSolutionModalRef = null;
  }

  publishTaskSolution(editor?: RichContentEditorComponent): void {
    this.publishRichContent(editor);
  }

  onTaskSolutionPublished(event: RichContentPublishedEvent, modal: any): void {
    this.handleContentModalPublished('taskSolution', event, modal);
    this.taskSolutionModalRef = null;
  }

  saveTask() {
    if (!this.canUpdate || this.isTaskClosed) {
      return;
    }

    if (this.formModel.ticketStatusId >= 900) {
      const confirmed = confirm(`Are you sure close task ${this.taskId}?`);

      if (!confirmed) {
        return;
      } else {
        this.updateTask();
      }
    } else {
      this.updateTask();
    }
  }

  updateTask(): void {
    // if (form.invalid || this.saving) {
    //   return;
    // }

    // NgbDateStruct dari datepicker -> 'YYYY-MM-DD' apa adanya.
    // Jangan menambah/mengurangi hari di sini: nilai picker sudah tanggal yang
    // dipilih user (sebelumnya ada '+ 1' yang membuat target selalu geser 1 hari).
    const targetCompletionDate = this.formatDateStruct(
      this.formModel.targetCompletionDate,
    );


      // get courent date
    const now = new Date();


    // get current yyyy-mm-dd
    const year = now.getFullYear();
    const month = String(now.getMonth() + 1).padStart(2, '0');
    const day = String(now.getDate()).padStart(2, '0');
    const currentDate = `${year}-${month}-${day}`;

    // get current hh:mm:ss 
    const hours = String(now.getHours()).padStart(2, '0');
    const minutes = String(now.getMinutes()).padStart(2, '0');
    const seconds = String(now.getSeconds()).padStart(2, '0');
    const actualCompletionDate = currentDate + ` ${hours}:${minutes}:${seconds}`;


    const payload = {
      ticketTypeId: this.taskTypeId,
      title: this.formModel.title.trim(),
      // Kolom lama = HTML publish (diisi server saat publish Editor.js).
      // Draft JSON pakai endpoint /ticket/:id/content/:field, bukan PUT ini.
      description: this.formModel.description.trim(),
      projectId: this.formModel.projectId,
      submitBy: this.formModel.submitBy,
      submitDate: this.toApiDateTime(this.formModel.submitDate),
      // Tanggal + jam digabung apa adanya: 'YYYY-MM-DD HH:mm:00'.
      targetCompletionDate: targetCompletionDate
        ? `${targetCompletionDate} ${this.formModel.targetCompletionTime || '00:00'}:00`
        : '',
      assignTo: this.formModel.assignTo,
      taskSolution: this.formModel.taskSolution.trim(),
      actualCompletionDate: actualCompletionDate,
      ticketStatusId: Number(this.formModel.ticketStatusId),
      rating: Number(this.formModel.rating),
      ratesBy: Number(this.formModel.ratesBy),
      issueNo: this.formModel.issueNo.trim(),
      wasTicketStatusId: this.ticketStatusId,
      wasAssignTo: this.assignTo,
      updateBy: this.formModel.submitBy,
      ticketCategoryId: Number(this.formModel.ticketCategoryId),
      // Module: hanya diproses server bila issueNo kosong/null
      productChildId: String(this.formModel.productChildId || '').trim(),
    };
    console.log('saveTask payload', payload);

    this.saving = true;
    this.message = '';
    this.errorMessage = '';

    this.apiService.put(`/ticket/${this.taskId}`, payload).subscribe({
      next: (response) => {
       this.saving = false;
        this.message = response?.message || 'Task updated.';

        // Sinkronkan Module di task lokal supaya tampilan view langsung ikut berubah.
        this.syncTaskModule(payload.productChildId);

        // Kalau task ditutup/di-cancel, langsung sinkronkan state supaya
        // tombol edit / add activity / checklist ikut terkunci.
        if (Number(payload.ticketStatusId) >= 900) {
          this.formMode = 'view';
          this.loadTaskDetail();
          this.loadTaskDetailLog();
        }

       this.socketNotificationService.emitReloadAction();
       
      },
      error: (error) => {
        this.saving = false;
        this.errorMessage = error?.error?.message || 'Failed to update task.';
      },
    });
  }

  submitRate() {
    console.log(this.me);
    const payload = {
      taskSolution: this.formModel.taskSolution.trim(),
      rating: Number(this.formModel.rating),
      ratesBy: this.me.id,
      updateBy: this.me.id,
    };
    console.log('submitRate payload', payload);

    this.saving = true;
    this.message = '';
    this.errorMessage = '';

    this.apiService
      .put(`/ticket/${this.taskId}/submitRate`, payload)
      .subscribe({
        next: (response) => {
          this.saving = false;
          this.message = response?.message || 'Task updated.';
          this.formMode = 'view';
          this.loadTaskDetail();
          this.loadTaskDetailLog();
        },
        error: (error) => {
          this.saving = false;
          this.errorMessage = error?.error?.message || 'Failed to update task.';
        },
      });
  }

  deleteTask(): void {
    if (this.deleting || !this.taskId || !this.canDelete) {
      return;
    }

    const confirmed = confirm(`Delete task ${this.taskId}?`);

    if (!confirmed) {
      return;
    }

    this.deleting = true;
    this.errorMessage = '';

    this.apiService.delete(`/ticket/${this.taskId}`).subscribe({
      next: () => {
        this.deleting = false;
        history.back();
      },
      error: (error) => {
        this.deleting = false;
        this.errorMessage = error?.error?.message || 'Failed to delete task.';
      },
    });
  }

  private defaultForm(): any {
    const now = new Date();
    const plusSevenDays = new Date();
    plusSevenDays.setDate(plusSevenDays.getDate() + 7);

    return {
      crNoRef: '',
      title: '',
      description: '',
      projectId: '',
      submitBy: '',
      submitDate: this.toDateTimeInputValue(now),
      targetCompletionDate: this.toDateInputValue(plusSevenDays),
      targetCompletionTime: `${String(now.getHours()).padStart(2, '0')}:${String(
        now.getMinutes(),
      ).padStart(2, '0')}`,
      assignTo: '',
      taskSolution: '',
      actualCompletionDate: this.toDateInputValue(plusSevenDays),
      ticketStatusId: 100,
      rating: 0,
      ratesBy: 0,
      issueNo: '',
      ticketCategoryId: 0,
      productChildId: '',
    };
  }

  /**
   * Nilai datepicker (NgbDateStruct: { year, month, day }) -> 'YYYY-MM-DD'.
   * String 'YYYY-MM-DD' / 'YYYY-MM-DD HH:mm:ss' juga diterima dan dipotong
   * bagian tanggalnya saja. Mengembalikan '' bila nilai tidak valid.
   * Catatan: tidak ada penyesuaian hari (offset) di sini.
   */
  private formatDateStruct(value: any): string {
    if (!value) {
      return '';
    }

    if (typeof value === 'string') {
      return value.trim().split('T')[0].split(' ')[0];
    }

    const year = Number(value['year']);
    const month = Number(value['month']);
    const day = Number(value['day']);

    if (!year || !month || !day) {
      return '';
    }

    return (
      String(year) +
      '-' +
      String(month).padStart(2, '0') +
      '-' +
      String(day).padStart(2, '0')
    );
  }

  private parseDateParts(dateStr: string | null | undefined): {
    year: number;
    month: number;
    day: number;
  } {
    if (!dateStr) {
      return { year: 0, month: 0, day: 0 }; // atau null kalau form model kamu terima null
    }

    const datePart = String(dateStr).split(' ')[0].split('T')[0];
    const [yyyy, mm, dd] = datePart.split('-');

    return {
      year: Number(yyyy),
      month: Number(mm),
      day: Number(dd),
    };
  }

  private parseTimeParts(dateStr: string | null | undefined): string {
    if (!dateStr) {
      return '00:00';
    }

    const parts = String(dateStr).split(/[ T]/);
    const timePart = parts[1] || '';

    if (!timePart) {
      return '00:00';
    }

    const [hour = '00', minute = '00'] = timePart.split(':');
    return `${String(hour).padStart(2, '0')}:${String(minute).padStart(2, '0')}`;
  }

  private populateFormFromTask(): void {
    console.log('populateFormFromTask', this.task.targetCompletionDate);

    const targetCompletionDate = this.parseDateParts(this.task?.targetCompletionDate);
    const actualCompletionDate = this.parseDateParts(this.task?.actualCompletionDate);


    this.formModel = {
      crNoRef: String(this.task?.crNoRef || ''),
      title: String(this.task?.title || ''),
      description: String(this.task?.description || ''),
      projectId: String(this.task?.projectId || ''),
      submitBy: this.task?.submitBy,
      submitDate: this.toDateTimeLocalInput(this.task?.submitDate),
      targetCompletionDate: targetCompletionDate,
      targetCompletionTime: this.parseTimeParts(this.task?.targetCompletionDate),
      assignTo: this.task?.assignTo,
      taskSolution: String(this.task?.taskSolution || ''),
      actualCompletionDate: actualCompletionDate,
      ticketStatusId: Number(this.task?.ticketStatusId ?? 100),
      rating: Number(this.task?.rating ?? 0),
      ratesBy: Number(this.task?.ratesBy ?? 0),
      issueNo: String(this.task?.issueNo || ''),
      ticketCategoryId: Number(this.task?.ticketCategoryId ?? 0),
      productChildId: String(this.task?.productChildId || '').trim(),
    };
  }

  private toApiDateTime(input: string): string {
    if (!input) {
      return '';
    }

    return input.replace('T', ' ') + ':00';
  }

  private toDateTimeLocalInput(value: unknown): string {
    if (!value) {
      return '';
    }

    const date = new Date(String(value));

    if (Number.isNaN(date.getTime())) {
      return '';
    }

    const yyyyMmDd = this.toDateInputValue(date);
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    return `${yyyyMmDd}T${hour}:${minute}`;
  }

  private toDateInputValue(date: Date): string {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const day = String(date.getDate()).padStart(2, '0');
    return `${year}-${month}-${day}`;
  }

  private toDateTimeInputValue(date: Date): string {
    const yyyyMmDd = this.toDateInputValue(date);
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');
    return `${yyyyMmDd}T${hour}:${minute}`;
  }

  get allFiles(): File[] {
    return this.rows.flatMap((row) => row.files);
  }

  addRow(): void {
    this.rows.push({ files: [], previews: [] });
  }

  removeRow(rowIndex: number): void {
    if (this.rows.length === 1) return;
    this.rows = this.rows.filter((_, i) => i !== rowIndex);
  }

  onFileSelected(event: Event, rowIndex: number): void {
    const input = event.target as HTMLInputElement;
    if (!input.files?.length) return;

    const files = Array.from(input.files);
    this.rows[rowIndex].files = files;
    this.rows[rowIndex].previews = [];

    files.forEach((file) => {
      const reader = new FileReader();
      reader.onload = (e) => {
        this.rows[rowIndex].previews.push(e.target?.result as string);
      };
      reader.readAsDataURL(file);
    });
  }

  removeFile(rowIndex: number, fileIndex: number): void {
    this.rows[rowIndex].files = this.rows[rowIndex].files.filter(
      (_, i) => i !== fileIndex,
    );
    this.rows[rowIndex].previews = this.rows[rowIndex].previews.filter(
      (_, i) => i !== fileIndex,
    );
  }

  private toSqlDateTime(
    value: NgbDateStruct | null,
    timeValue: string,
  ): string {
    if (!value?.year || !value?.month || !value?.day) {
      return '';
    }

    const normalizedTime = String(timeValue || '').trim();

    if (!normalizedTime) {
      return '';
    }

    const year = String(value.year).padStart(4, '0');
    const month = String(value.month).padStart(2, '0');
    const day = String(value.day).padStart(2, '0');

    const [hour = '00', minute = '00'] = normalizedTime.split(':');
    const safeHour = String(hour).padStart(2, '0');
    const safeMinute = String(minute).padStart(2, '0');

    return `${year}-${month}-${day} ${safeHour}:${safeMinute}:00`;
  }

  submitActivity(): void {
    if (!this.taskId || this.isTaskClosed) {
      return;
    }

    this.saving = true;
    this.message = '';
    this.errorMessage = '';

    const formData = new FormData();
    formData.append('ticketId', this.taskId);
    formData.append('description', this.descriptionLog.trim());
    formData.append('submitBy', this.formModel.submitBy);
    formData.append('parentId', this.replyLog.id || '');

    const starDateTime = this.toSqlDateTime(this.starDateTime, this.starTime);
    const closeDateTime = this.toSqlDateTime(
      this.closeDateTime,
      this.closeTime,
    );

    if (!starDateTime || !closeDateTime) {
      this.saving = false;
      this.errorMessage = 'Start Date Time dan Close Date Time wajib diisi.';
      return;
    }

    formData.append('starDateTime', starDateTime);
    formData.append('closeDateTime', closeDateTime);

    // Append semua file dari semua rows
    this.allFiles.forEach((file) => {
      formData.append('files', file);
    });

    // Kirim sekaligus — text fields + files dalam 1 request
    this.http
      .post(`${environment.apiBaseUrl}/ticket/log/${this.taskId}`, formData, {
        reportProgress: true,
        observe: 'events',
      })
      .pipe(
        map((event) => {
          if (event.type === HttpEventType.UploadProgress && event.total) {
            this.progress = Math.round((event.loaded / event.total) * 100);
            this.isUploading = true;
          }
          if (event.type === HttpEventType.Response) {
            return event.body;
          }
          return null;
        }),
        filter((result) => result !== null),
      )
      .subscribe({
        next: (response: any) => {
          this.saving = false;
          this.isUploading = false;
          this.progress = 0;
          this.descriptionLog = '';
          this.rows = [{ files: [], previews: [] }];
          this.message = response?.message || 'Activity submitted.';
          this.formMode = 'view';
          this.modalService.dismissAll();
          this.loadTaskDetailLog();
        },
        error: (error) => {
          this.saving = false;
          this.isUploading = false;
          this.errorMessage =
            error?.error?.message || 'Failed to submit activity.';
        },
      });
  }

  imgUrlLog: string = '';
  imgPopup(content: any, item: any) {
    this.imgUrlLog = item.url;
    this.modalService.open(content, { size: 'lg' });
  }

  isImageAttachment(item: any): boolean {
    const mime = String(item?.mimetype || '').toLowerCase();
    if (mime.startsWith('image/')) {
      return true;
    }
    const name = String(item?.originalName || item?.filename || '').toLowerCase();
    return /\.(jpe?g|png|gif|webp|bmp)$/i.test(name);
  }
}
