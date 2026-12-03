import { CommonModule } from '@angular/common';
import { Component, OnInit, inject } from '@angular/core';
import { ActivatedRoute, RouterModule } from '@angular/router';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';

/**
 * Isi report project (dibuka di tab browser baru dari halaman
 * Client Project Report setelah tombol Submit diklik).
 *
 * URL: #/client/project/report/result?id=PRJ-xxx&startDate=yyyy-mm-dd&endDate=yyyy-mm-dd
 */
@Component({
  selector: 'app-client-project-report-result',
  standalone: true,
  imports: [CommonModule, RouterModule],
  templateUrl: './client-project-report-result.component.html',
  styleUrl: './client-project-report-result.component.css',
})
export class ClientProjectReportResultComponent implements OnInit {
  private readonly route = inject(ActivatedRoute);
  private readonly apiService = inject(ApiService);
  private readonly authService = inject(AuthService);

  readonly moduleId = 2002;

  get canAccessPage(): boolean {
    return this.authService.hasPermission(this.moduleId, 'r');
  }

  projectId = '';
  project: any | null = null;

  /** Filter tanggal dari query param (format API: yyyy-mm-dd). */
  startDate = '';
  endDate = '';

  rows: any[] = [];
  summary: any[] = [];

  loadingProject = false;
  loadingReport = false;
  exporting = false;

  message = '';
  errorMessage = '';

  /**
   * Definisi kolom sheet detail: judul, lebar, perataan, dan format angka.
   * Dipakai untuk header tabel sekaligus lebar kolom di file Excel.
   */
  private readonly detailColumns: {
    header: string;
    width: number;
    numFmt?: string;
    align?: 'left' | 'right';
  }[] = [
    { header: 'No', width: 6 },
    { header: 'Submit Date', width: 20 },
    { header: 'ID', width: 14 },
    { header: 'Product', width: 22 },
    { header: 'Module', width: 24 },
    { header: 'Category', width: 22 },
    { header: 'Title', width: 38 },
    { header: 'Description', width: 45 },
    { header: 'Solution', width: 45 },
    { header: 'Status', width: 14 },
    { header: 'Hours', width: 10, numFmt: '0.00', align: 'right' },
    { header: 'Actual Working Hour', width: 16, numFmt: '0.00', align: 'right' },
    { header: 'Est. Cost', width: 14, numFmt: '#,##0.00', align: 'right' },
  ];

  get projectLabel(): string {
    const name = String(this.project?.name || '').trim();
    return name ? `${this.projectId} - ${name}` : this.projectId;
  }

  /** Rentang tanggal report, mis. "01 Jan 2024 - 31 Dec 2024". */
  get periodLabel(): string {
    const start = this.formatDisplayDate(this.startDate);
    const end = this.formatDisplayDate(this.endDate);

    if (!start && !end) {
      return '-';
    }

    return `${start || '-'} - ${end || '-'}`;
  }

  ngOnInit(): void {
    if (!this.canAccessPage) {
      return;
    }

    const query = this.route.snapshot.queryParamMap;
    this.projectId = String(query.get('id') || '').trim();
    this.startDate = String(query.get('startDate') || '').trim();
    this.endDate = String(query.get('endDate') || '').trim();

    if (!this.projectId) {
      this.errorMessage = 'Project id is missing in the URL.';
      return;
    }

    this.loadProject();
    this.loadReport();
  }

  /**
   * Tutup tab report ini.
   *
   * Tab ini dibuka lewat window.open() dari halaman Client Project Report,
   * sehingga browser mengizinkan window.close(). Bila URL dibuka langsung
   * (bookmark / diketik manual) browser menolak menutup, jadi tampilkan
   * petunjuk untuk menutup manual.
   */
  closeTab(): void {
    window.close();

    setTimeout(() => {
      if (!window.closed) {
        this.message = 'This tab could not be closed automatically. Please close it manually (Ctrl+W / Cmd+W).';
      }
    }, 300);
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
      },
      error: () => {
        this.loadingProject = false;
        this.project = null;
      },
    });
  }

  loadReport(): void {
    if (!this.projectId) {
      return;
    }

    if (!this.isDateRangeValid()) {
      this.errorMessage = 'Start Date cannot be greater than End Date.';
      return;
    }

    this.errorMessage = '';
    this.loadingReport = true;

    // Data case (ticketTypeId = 2) milik project pada rentang tanggal terpilih.
    this.apiService
      .get(`/project/${encodeURIComponent(this.projectId)}/report/cases`, {
        startDate: this.startDate,
        endDate: this.endDate,
      })
      .subscribe({
        next: (response) => {
          this.loadingReport = false;

          // Endpoint mengembalikan { cases, summary }; tetap dukung bentuk array
          // lama supaya halaman tidak kosong saat backend belum di-deploy.
          const payload = response?.data;
          const cases = Array.isArray(payload)
            ? payload
            : Array.isArray(payload?.cases)
              ? payload.cases
              : [];

          this.rows = cases.map((row: any) => this.toDisplayRow(row));
          this.summary = Array.isArray(payload?.summary) ? payload.summary : [];
        },
        error: (error) => {
          this.loadingReport = false;
          this.rows = [];
          this.summary = [];
          this.errorMessage = error?.error?.message || 'Failed to load project report.';
        },
      });
  }

  /**
   * Download report sebagai file Excel asli (.xlsx) memakai ExcelJS.
   * Library di-import dinamis supaya bundle awal tidak ikut membesar (~1 MB).
   */
  async exportToExcel(): Promise<void> {
    if (!this.rows.length || this.exporting) {
      return;
    }

    this.exporting = true;
    this.message = '';
    this.errorMessage = '';

    try {
      const exceljs = await import('exceljs');
      const ExcelJS = exceljs.default ?? exceljs;

      const workbook = new ExcelJS.Workbook();

      workbook.creator = '8ThinkTank Ticketing';
      workbook.created = new Date();
      workbook.modified = new Date();

      this.buildDetailSheet(workbook);
      this.buildSummarySheet(workbook);

      const content = await workbook.xlsx.writeBuffer();
      const fileName = `project-report-${this.projectId}-${this.startDate || 'all'}-${this.endDate || 'all'}.xlsx`;

      this.downloadFile(
        new Blob([content], {
          type: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        }),
        fileName,
      );

      this.message = `Report exported to Excel: ${fileName}`;
    } catch {
      this.errorMessage = 'Failed to export report to Excel.';
    } finally {
      this.exporting = false;
    }
  }

  /** Sheet detail: info project + tabel case + baris total. */
  private buildDetailSheet(workbook: import('exceljs').Workbook): void {
    const columns = this.detailColumns;
    const lastColumn = this.columnLetter(columns.length);
    const headerRowNumber = 7;

    const sheet = workbook.addWorksheet('Project Report', {
      views: [{ state: 'frozen', ySplit: headerRowNumber }],
      pageSetup: { orientation: 'landscape', fitToPage: true, fitToWidth: 1, fitToHeight: 0 },
    });

    sheet.columns = columns.map((column) => ({ width: column.width }));
    sheet.properties.defaultRowHeight = 18;

    // 1 baris judul, 4 baris info, lalu 1 baris kosong sebelum header tabel.
    const titleRow = sheet.addRow(['Project Report']);
    sheet.mergeCells(`A${titleRow.number}:${lastColumn}${titleRow.number}`);
    titleRow.height = 24;
    titleRow.getCell(1).font = { bold: true, size: 14, color: { argb: 'FF1F4E78' } };
    titleRow.getCell(1).alignment = { vertical: 'middle' };

    this.addInfoRow(sheet, 'Project', this.projectLabel || '-', lastColumn);
    this.addInfoRow(sheet, 'Period', this.periodLabel, lastColumn);
    this.addInfoRow(sheet, 'Total Case', this.rows.length, lastColumn);
    this.addInfoRow(sheet, 'Generated', this.formatDateTime(new Date().toISOString()), lastColumn);
    sheet.addRow([]);

    const headerRow = sheet.addRow(columns.map((column) => column.header));
    headerRow.height = 22;
    this.styleHeaderRow(headerRow);

    const firstDataRow = headerRow.number + 1;

    this.rows.forEach((row: any, index: number) => {
      const dataRow = sheet.addRow([
        index + 1,
        this.formatDateTime(row?.submitDate),
        this.toCellText(row?.id),
        this.toCellText(row?.product),
        this.toCellText(row?.productChild),
        this.toCellText(row?.category),
        this.toCellText(row?.title),
        this.toCellText(row?.description),
        this.toCellText(row?.taskSolution),
        this.toCellText(row?.status),
        this.toNumber(row?.hours),
        this.toNumber(row?.actualWorkingHour),
        this.toNumber(row?.ticketEstimationCost),
      ]);

      dataRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
        const column = columns[columnNumber - 1];

        cell.alignment = { vertical: 'top', wrapText: true, horizontal: column?.align || 'left' };
        cell.border = this.cellBorder('FFD9D9D9');

        if (index % 2 === 1) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F5F9' } };
        }

        if (column?.numFmt) {
          cell.numFmt = column.numFmt;
        }
      });
    });

    const lastDataRow = firstDataRow + this.rows.length - 1;
    const totalHours = this.sumBy((row: any) => row?.hours);
    const totalActualHours = this.sumBy((row: any) => row?.actualWorkingHour);
    const totalCost = this.sumBy((row: any) => row?.ticketEstimationCost);

    const totalsRow = sheet.addRow([
      'Total',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      '',
      this.sumFormula(11, firstDataRow, lastDataRow, totalHours),
      this.sumFormula(12, firstDataRow, lastDataRow, totalActualHours),
      this.sumFormula(13, firstDataRow, lastDataRow, totalCost),
    ]);

    sheet.mergeCells(`A${totalsRow.number}:${this.columnLetter(10)}${totalsRow.number}`);
    totalsRow.height = 20;
    totalsRow.getCell(1).alignment = { horizontal: 'right', vertical: 'middle' };
    totalsRow.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
      const column = columns[columnNumber - 1];

      cell.font = { bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
      cell.border = this.cellBorder('FFB7C3D0');

      if (column?.numFmt) {
        cell.numFmt = column.numFmt;
      }
    });

    // Auto filter hanya mencakup baris header sampai data terakhir (total di luar filter).
    sheet.autoFilter = {
      from: { row: headerRow.number, column: 1 },
      to: { row: lastDataRow, column: columns.length },
    };

    sheet.headerFooter.oddFooter = '&L8ThinkTank Ticketing&CProject Report&RPage &P of &N';
  }

  /** Sheet ringkasan jumlah case per category (bila API mengirim data summary). */
  private buildSummarySheet(workbook: import('exceljs').Workbook): void {
    if (!this.summary.length) {
      return;
    }

    const sheet = workbook.addWorksheet('Summary');

    sheet.columns = [{ width: 34 }, { width: 14 }];
    sheet.properties.defaultRowHeight = 18;

    const titleRow = sheet.addRow(['Summary by Category']);
    sheet.mergeCells(`A${titleRow.number}:B${titleRow.number}`);
    titleRow.height = 22;
    titleRow.getCell(1).font = { bold: true, size: 13, color: { argb: 'FF1F4E78' } };

    const headerRow = sheet.addRow(['Category', 'Total']);
    this.styleHeaderRow(headerRow);

    let grandTotal = 0;

    this.summary.forEach((item: any, index: number) => {
      const total = this.toNumber(item?.total);
      grandTotal += total;

      const row = sheet.addRow([this.toCellText(item?.category) || '-', total]);

      row.eachCell({ includeEmpty: true }, (cell, columnNumber) => {
        cell.border = this.cellBorder('FFD9D9D9');
        cell.alignment = { vertical: 'middle', horizontal: columnNumber === 1 ? 'left' : 'right' };

        if (index % 2 === 1) {
          cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF2F5F9' } };
        }
      });
    });

    const lastDataRow = headerRow.number + this.summary.length;
    const totalRow = sheet.addRow([
      'Total',
      this.sumFormula(2, headerRow.number + 1, lastDataRow, grandTotal),
    ]);

    totalRow.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFE8EEF7' } };
      cell.border = this.cellBorder('FFB7C3D0');
    });
  }

  /** Baris info (label + value) di atas tabel; value di-merge sampai kolom terakhir. */
  private addInfoRow(
    sheet: import('exceljs').Worksheet,
    label: string,
    value: string | number,
    lastColumn: string,
  ): void {
    const row = sheet.addRow([label, value]);

    sheet.mergeCells(`B${row.number}:${lastColumn}${row.number}`);
    row.getCell(1).font = { bold: true, color: { argb: 'FF44546A' } };
    row.getCell(2).font = { color: { argb: 'FF44546A' } };
  }

  private styleHeaderRow(row: import('exceljs').Row): void {
    row.eachCell({ includeEmpty: true }, (cell) => {
      cell.font = { bold: true, color: { argb: 'FFFFFFFF' } };
      cell.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF1F4E78' } };
      cell.alignment = { vertical: 'middle', horizontal: 'center', wrapText: true };
      cell.border = this.cellBorder('FFB7C3D0');
    });
  }

  private cellBorder(argb: string): Partial<import('exceljs').Borders> {
    const side = { style: 'thin' as const, color: { argb } };

    return { top: side, left: side, bottom: side, right: side };
  }

  private sumFormula(
    columnNumber: number,
    firstRow: number,
    lastRow: number,
    result: number,
  ): import('exceljs').CellValue {
    const letter = this.columnLetter(columnNumber);

    // result ikut ditulis supaya nilai total tetap tampil walau file dibuka
    // oleh aplikasi yang tidak menghitung ulang formula.
    return { formula: `SUM(${letter}${firstRow}:${letter}${lastRow})`, result };
  }

  private sumBy(selector: (row: any) => any): number {
    return this.rows.reduce((total, row) => total + this.toNumber(selector(row)), 0);
  }

  private downloadFile(content: Blob, fileName: string): void {
    const url = URL.createObjectURL(content);
    const link = document.createElement('a');

    link.href = url;
    link.download = fileName;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);

    // Beri waktu browser memulai download sebelum object URL dibebaskan.
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }

  /** Nomor kolom (1-based) -> huruf kolom Excel ("A", "Z", "AA", ...). */
  private columnLetter(columnNumber: number): string {
    let letter = '';
    let value = columnNumber;

    while (value > 0) {
      const remainder = (value - 1) % 26;

      letter = String.fromCharCode(65 + remainder) + letter;
      value = Math.floor((value - 1) / 26);
    }

    return letter;
  }

  /**
   * Lengkapi row dengan versi teks biasa (tanpa tag HTML) untuk kolom
   * Title / Description / Solution, karena isi kolom tersebut berasal dari
   * rich text editor (ngx-editor) sehingga masih mengandung tag seperti <p>.
   */
  private toDisplayRow(row: any): any {
    return {
      ...row,
      titleText: this.toPlainText(row?.title),
      descriptionText: this.toPlainText(row?.description),
      taskSolutionText: this.toPlainText(row?.taskSolution),
    };
  }

  trackById(index: number, item: any): any {
    return item?.id || index;
  }

  /**
   * Warna badge status berdasarkan nama dari API.
   * Mengikuti color di tabel ticket_status: Open=warning, In Progress=secondary,
   * Verified=primary, Closed=success, Cancelled=danger.
   */
  statusBadge(status: string): string {
    switch (String(status || '').trim().toLowerCase()) {
      case 'open':
        return 'bg-warning text-dark';
      case 'in progress':
        return 'bg-secondary';
      case 'verified':
        return 'bg-primary';
      case 'closed':
        return 'bg-success';
      case 'cancelled':
      case 'canceled':
        return 'bg-danger';
      default:
        return 'bg-secondary';
    }
  }

  /** Tanggal + jam dari API ("yyyy-mm-dd HH:mm:ss") -> "dd MMM yyyy HH:mm". */
  formatDateTime(value: any): string {
    if (!value) {
      return '-';
    }

    const raw = String(value).trim();
    // Safari/Firefox gagal parse "yyyy-mm-dd HH:mm:ss", jadi pakai pemisah "T".
    const normalized = raw.includes(' ') && !raw.includes('T') ? raw.replace(' ', 'T') : raw;
    const date = new Date(normalized);

    if (isNaN(date.getTime())) {
      return raw;
    }

    const months = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
    const day = String(date.getDate()).padStart(2, '0');
    const hour = String(date.getHours()).padStart(2, '0');
    const minute = String(date.getMinutes()).padStart(2, '0');

    return `${day} ${months[date.getMonth()]} ${date.getFullYear()} ${hour}:${minute}`;
  }

  /** Tanggal dari query param (yyyy-mm-dd) -> "dd MMM yyyy" (local time). */
  private formatDisplayDate(value: any): string {
    if (!value) {
      return '';
    }

    const raw = String(value).trim();
    const dateOnly = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
    const date = dateOnly
      ? new Date(Number(dateOnly[1]), Number(dateOnly[2]) - 1, Number(dateOnly[3]))
      : new Date(raw);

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

    return this.startDate <= this.endDate;
  }

  /**
   * Ubah teks rich text (HTML) menjadi teks biasa: tag dibuang, sedangkan
   * <br> dan akhir paragraf/list dijadikan baris baru agar isi tetap utuh
   * dan terbaca (mis. "<p>halo</p>" -> "halo").
   */
  private toPlainText(value: any): string {
    const raw = String(value ?? '').replace(/\r\n?/g, '\n').trim();

    if (!raw || !/<[a-z!/][^>]*>/i.test(raw)) {
      return this.normalizePlainText(raw);
    }

    const withLineBreaks = raw
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|li|tr|h[1-6]|blockquote)\s*>/gi, '\n');

    const doc = new DOMParser().parseFromString(withLineBreaks, 'text/html');
    const text = (doc.body.textContent || '').replace(/\u00a0/g, ' ');

    return this.normalizePlainText(text);
  }

  /** Rapikan spasi/baris baru sisa hasil pembuangan tag HTML. */
  private normalizePlainText(value: string): string {
    return value
      .replace(/[ \t]+/g, ' ')
      .replace(/ *\n */g, '\n')
      .replace(/\n{3,}/g, '\n\n')
      .trim();
  }

  /** Nilai sel teks: buang tag HTML & baris baru/spasi berlebih agar sel Excel rapi. */
  private toCellText(value: any): string {
    return this.toPlainText(value).replace(/\s+/g, ' ').trim();
  }

  private toNumber(value: any): number {
    const number = Number(value ?? 0);

    return Number.isFinite(number) ? number : 0;
  }
}

