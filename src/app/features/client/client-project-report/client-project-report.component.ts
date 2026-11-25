import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { NgbDatepickerModule, NgbDateStruct } from '@ng-bootstrap/ng-bootstrap';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-client-project-report',
  standalone: true,
  imports: [CommonModule, FormsModule, RouterModule, NgbDatepickerModule],
  templateUrl: './client-project-report.component.html',
  styleUrl: './client-project-report.component.css',
})
export class ClientProjectReportComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly apiService = inject(ApiService);
  private readonly authService = inject(AuthService);

  readonly moduleId = 2002;

  get canAccessPage(): boolean {
    return this.authService.hasPermission(this.moduleId, 'r');
  }

  projectId = '';
  project: any | null = null;

  /** User yang ter-assign ke project (checked = 1), PIC di urutan pertama. */
  teamMembers: any[] = [];

  startDate: NgbDateStruct = this.toDateStruct(this.addMonths(new Date(), -1));
  endDate: NgbDateStruct = this.toDateStruct(new Date());

  loadingProject = false;
  loadingReport = false;

  message = '';
  errorMessage = '';

  rows: any[] = [];

  get projectLabel(): string {
    const name = String(this.project?.name || '').trim();
    return name ? `${this.projectId} - ${name}` : this.projectId;
  }

  /** Nama client dari project detail (fallback ke clientId). */
  get clientLabel(): string {
    const name = String(this.project?.clientName || '').trim();
    return name || String(this.project?.clientId || '') || '-';
  }

  /** Status project: 1 = Active, selain itu Closed Project. */
  get projectStatusLabel(): string {
    if (!this.project) {
      return '-';
    }

    return Number(this.project.status) === 1 ? 'Active' : 'Closed Project';
  }

  /** Rentang tanggal project, mis. "01 Jan 2024 - 31 Dec 2024". */
  get projectPeriod(): string {
    const start = this.formatDisplayDate(this.project?.startDate);
    const end = this.formatDisplayDate(this.project?.endDate);

    if (!start && !end) {
      return '-';
    }

    return `${start || '-'} - ${end || '-'}`;
  }

  /** Nama PIC (user dengan asManager = 1). */
  get picNames(): string {
    const names = this.teamMembers
      .filter((user: any) => Number(user?.asManager) === 1)
      .map((user: any) => String(user?.name || '').trim())
      .filter((name: string) => !!name);

    return names.length ? names.join(', ') : '-';
  }

  ngOnInit(): void {
    if (!this.canAccessPage) {
      return;
    }

    // URL yang didukung:
    // #/client/project/report/PRJ-0C41009D   -> path param (dipakai tombol Generate Report)
    // #/client/project/report?id=PRJ-0C41009D -> query param
    const idFromPath = this.route.snapshot.paramMap.get('id');
    const idFromQuery = this.route.snapshot.queryParamMap.get('id');
    this.projectId = String(idFromPath || idFromQuery || '').trim();

    if (!this.projectId) {
      this.errorMessage = 'Project id is missing in the URL.';
      return;
    }

    this.loadProject();
    this.loadReport(false);
  }

  goBack(): void {
    // Halaman ini biasanya dibuka di tab baru, jadi kembali ke Client Detail
    // (bukan history.back()) supaya tombolnya tetap berfungsi.
    const clientId = Number(this.project?.clientId ?? 0);

    if (clientId) {
      void this.router.navigate(['/clients', clientId]);
      return;
    }

    void this.router.navigate(['/clients']);
  }

  loadProject(): void {
    if (!this.projectId) {
      return;
    }

    this.loadingProject = true;

    this.apiService.get(`/project/detail/${this.projectId}`).subscribe({
      next: (response) => {
        this.loadingProject = false;
        this.project = response?.data || null;
        this.teamMembers = this.extractTeamMembers(this.project);
      },
      error: () => {
        this.loadingProject = false;
        this.project = null;
        this.teamMembers = [];
      },
    });
  }

  /**
   * Mengambil data report sesuai filter tanggal.
   * @param showMessage tampilkan info "filter applied" (hanya untuk submit manual).
   */
  loadReport(showMessage = true): void {
    if (!this.projectId) {
      return;
    }

    if (!this.isDateRangeValid()) {
      this.errorMessage = 'Start Date cannot be greater than End Date.';
      return;
    }

    this.errorMessage = '';
    this.message = '';
    this.loadingReport = true;

    // TODO: sambungkan ke endpoint report project setelah API-nya tersedia, contoh:
    // this.apiService
    //   .get('/project/report', {
    //     id: this.projectId,
    //     startDate: this.toApiDate(this.startDate),
    //     endDate: this.toApiDate(this.endDate),
    //   })
    //   .subscribe({
    //     next: (response) => {
    //       this.loadingReport = false;
    //       this.rows = Array.isArray(response?.data) ? response.data : [];
    //     },
    //     error: (error) => {
    //       this.loadingReport = false;
    //       this.rows = [];
    //       this.errorMessage = error?.error?.message || 'Failed to load project report.';
    //     },
    //   });

    // Konten report menyusul, sementara filter hanya divalidasi.
    this.rows = [];
    this.loadingReport = false;

    if (showMessage) {
      this.message = `Filter applied (${this.toApiDate(this.startDate)} to ${this.toApiDate(this.endDate)}). Report content will be added later.`;
    }
  }

  resetFilter(): void {
    this.startDate = this.toDateStruct(this.addMonths(new Date(), -1));
    this.endDate = this.toDateStruct(new Date());
    this.message = '';
    this.errorMessage = '';
    this.loadReport(false);
  }

  trackById(index: number, item: any): any {
    return item?.id || index;
  }

  /**
   * Ambil user yang ter-assign ke project.
   * Endpoint /project/detail/:id mengembalikan semua user (userTypeId = 1),
   * yang ter-assign ditandai `checked = 1` dan PIC ditandai `asManager = 1`.
   */
  private extractTeamMembers(project: any): any[] {
    const users = Array.isArray(project?.users) ? project.users : [];

    return users
      .filter((user: any) => Number(user?.checked) === 1)
      .sort(
        (a: any, b: any) =>
          Number(b?.asManager ?? 0) - Number(a?.asManager ?? 0) ||
          String(a?.name ?? '').localeCompare(String(b?.name ?? '')),
      );
  }

  /** Tanggal dari API (ISO / yyyy-mm-dd) -> "dd MMM yyyy" (local time). */
  private formatDisplayDate(value: any): string {
    if (!value) {
      return '';
    }

    const date = new Date(value);

    if (isNaN(date.getTime())) {
      return '';
    }

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

    return `${String(date.getDate()).padStart(2, '0')} ${months[date.getMonth()]} ${date.getFullYear()}`;
  }

  private isDateRangeValid(): boolean {
    if (!this.startDate || !this.endDate) {
      return true;
    }

    return this.toDateKey(this.startDate) <= this.toDateKey(this.endDate);
  }

  private addMonths(date: Date, months: number): Date {
    const result = new Date(date);
    result.setMonth(result.getMonth() + months);
    return result;
  }

  /** Tanggal (Date) -> NgbDateStruct untuk ngbDatepicker. */
  private toDateStruct(date: Date): NgbDateStruct {
    return {
      year: date.getFullYear(),
      month: date.getMonth() + 1,
      day: date.getDate(),
    };
  }

  /** NgbDateStruct -> angka pembanding (yyyymmdd). */
  private toDateKey(value: NgbDateStruct | null): number {
    if (!value) {
      return 0;
    }

    return Number(value.year) * 10000 + Number(value.month) * 100 + Number(value.day);
  }

  /** NgbDateStruct -> string "yyyy-mm-dd" untuk query API. */
  private toApiDate(value: NgbDateStruct | null): string {
    if (!value) {
      return '';
    }

    const year = String(value.year).padStart(4, '0');
    const month = String(value.month).padStart(2, '0');
    const day = String(value.day).padStart(2, '0');

    return `${year}-${month}-${day}`;
  }
}
