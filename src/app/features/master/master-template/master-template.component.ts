import { CommonModule } from '@angular/common';
import { Component, inject } from '@angular/core';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { firstValueFrom } from 'rxjs';
import { ApiService } from '../../../core/services/api.service';
import { AuthService } from '../../../core/services/auth.service';

@Component({
  selector: 'app-master-template',
  standalone: true,
  imports: [CommonModule, FormsModule],
  templateUrl: './master-template.component.html',
  styleUrl: './master-template.component.css',
})
export class MasterTemplateComponent {
  private readonly apiService = inject(ApiService);
  private readonly router = inject(Router);
  private readonly authService = inject(AuthService);

  readonly moduleId = 1010;
  // Rating master CRUD is guarded by the Rating module access right.
  readonly ratingModuleId = 2005;

  get canAccessPage(): boolean {
    return this.authService.hasPermission(this.moduleId, 'r');
  }

  get canDelete(): boolean {
    return this.authService.hasPermission(this.moduleId, 'd');
  }

  get canUse(): boolean {
    return this.authService.hasPermission(2001, 'c');
  }

  get canCreateRating(): boolean {
    return this.authService.hasPermission(this.ratingModuleId, 'c');
  }

  get canUpdateRating(): boolean {
    return this.authService.hasPermission(this.ratingModuleId, 'u');
  }

  get canDeleteRating(): boolean {
    return this.authService.hasPermission(this.ratingModuleId, 'd');
  }

  rows: any[] = [];
  loading = false;
  errorMessage = '';
  deleting = false;
  usingId: number | null = null;
  taskRows: any[] = [];
  loadingTasks = false;
  deletingTasks = false;
  disabledTaskDelete = true;

  ratingRows: any[] = [];
  loadingRatings = false;
  savingRatings = false;
  deletingRatingId: number | null = null;
  ratingMessage = '';
  ratingErrorMessage = '';
  private ratingKeySeed = 0;

  constructor() {
    if (!this.canAccessPage) {
      return;
    }

    this.loadRows();
    this.loadTaskTemplates();
    this.loadRatingRows();
  }

  loadRows(): void {
    this.loading = true;
    this.errorMessage = '';

    this.apiService.get('/project/templates').subscribe({
      next: (response) => {
        this.loading = false;
        this.rows = (Array.isArray(response?.data) ? response.data : []).map(
          (row: any) => ({ ...row, checked: false }),
        );
        this.updateDeleteState();
      },
      error: (error) => {
        this.loading = false;
        this.rows = [];
        this.updateDeleteState();
        this.errorMessage =
          error?.error?.message || 'Failed to load template data.';
      },
    });
  }

  loadTaskTemplates(): void {
    this.loadingTasks = true;

    this.apiService.get('/template/task').subscribe({
      next: (response) => {
        this.loadingTasks = false;
        this.taskRows = (Array.isArray(response?.data) ? response.data : []).map(
          (row: any) => ({ ...row, checked: false }),
        );
        this.updateTaskDeleteState();
      },
      error: () => {
        this.loadingTasks = false;
        this.taskRows = [];
        this.updateTaskDeleteState();
      },
    });
  }

  trackRating(_: number, row: any): any {
    return row?.__key ?? row?.id;
  }

  loadRatingRows(): void {
    if (this.loadingRatings) {
      return;
    }

    this.loadingRatings = true;
    this.ratingErrorMessage = '';

    this.apiService.get('/master/rating').subscribe({
      next: (response) => {
        this.loadingRatings = false;
        this.ratingRows = (Array.isArray(response?.data) ? response.data : []).map(
          (row: any) => ({
            ...row,
            id: Number(row?.id) || 0,
            name: String(row?.name ?? ''),
            status: Number(row?.status) === 0 ? 0 : 1,
            __isNew: false,
            __dirty: false,
            __key: this.nextRatingKey(),
          }),
        );
      },
      error: (error) => {
        this.loadingRatings = false;
        this.ratingRows = [];
        this.ratingErrorMessage =
          error?.error?.message || 'Failed to load rating question master.';
      },
    });
  }

  addRatingRow(): void {
    if (this.savingRatings || !this.canCreateRating) {
      return;
    }

    this.ratingMessage = '';
    this.ratingErrorMessage = '';
    this.ratingRows = [
      ...this.ratingRows,
      {
        id: 0,
        name: '',
        status: 1,
        __isNew: true,
        __dirty: true,
        __key: this.nextRatingKey(),
      },
    ];
  }

  markRatingDirty(row: any): void {
    row.__dirty = true;
    this.ratingMessage = '';
  }

  hasRatingChanges(): boolean {
    return this.ratingRows.some((row) => row.__dirty === true);
  }

  isRatingRowEditable(row: any): boolean {
    return row?.__isNew ? this.canCreateRating : this.canUpdateRating;
  }

  async saveRatingChanges(): Promise<void> {
    if (this.savingRatings || !this.hasRatingChanges()) {
      return;
    }

    if (!this.canCreateRating && !this.canUpdateRating) {
      return;
    }

    const changedRows = this.ratingRows.filter((row) => row.__dirty === true);
    const editableChanges = changedRows.filter((row) => this.isRatingRowEditable(row));

    if (!editableChanges.length) {
      this.ratingErrorMessage = 'You do not have access to save these changes.';
      return;
    }

    const invalidRow = editableChanges.find(
      (row) => !String(row?.name ?? '').trim(),
    );

    if (invalidRow) {
      this.ratingErrorMessage = 'Question name is required.';
      return;
    }

    this.savingRatings = true;
    this.ratingMessage = '';
    this.ratingErrorMessage = '';

    try {
      for (const row of editableChanges) {
        const payload = {
          name: String(row.name).trim(),
          status: Number(row.status) === 0 ? 0 : 1,
        };

        if (row.id) {
          await firstValueFrom(
            this.apiService.put(`/master/rating/${row.id}`, payload),
          );
        } else {
          await firstValueFrom(this.apiService.post('/master/rating', payload));
        }
      }

      this.ratingMessage = 'Rating question master updated successfully.';
      this.loadRatingRows();
    } catch (error: any) {
      this.ratingErrorMessage =
        error?.error?.message || 'Failed to save rating question master.';
    } finally {
      this.savingRatings = false;
    }
  }

  async deleteRatingRow(row: any): Promise<void> {
    if (this.savingRatings || this.deletingRatingId !== null) {
      return;
    }

    if (row?.__isNew) {
      this.ratingRows = this.ratingRows.filter((item) => item !== row);
      return;
    }

    if (!this.canDeleteRating) {
      return;
    }

    const id = Number(row?.id);

    if (!id) {
      return;
    }

    const confirmed = confirm(`Delete rating question "${row?.name || id}"?`);

    if (!confirmed) {
      return;
    }

    this.deletingRatingId = id;
    this.ratingMessage = '';
    this.ratingErrorMessage = '';

    try {
      await firstValueFrom(this.apiService.delete(`/master/rating/${id}`));
      this.ratingMessage = 'Rating question deleted successfully.';
      this.loadRatingRows();
    } catch (error: any) {
      this.ratingErrorMessage =
        error?.error?.message || 'Failed to delete rating question.';
    } finally {
      this.deletingRatingId = null;
    }
  }

  private nextRatingKey(): string {
    this.ratingKeySeed += 1;
    return `rating-${this.ratingKeySeed}`;
  }

  toggleTaskRowChecked(row: any): void {
    row.checked = !row.checked;
    this.updateTaskDeleteState();
  }

  async deleteSelectedTasks(): Promise<void> {
    if (this.deletingTasks || !this.canDelete) {
      return;
    }

    const selectedRows = this.taskRows.filter((row) => Boolean(row?.checked));

    if (!selectedRows.length) {
      this.updateTaskDeleteState();
      return;
    }

    const ids = selectedRows
      .map((row) => String(row?.id ?? '').trim())
      .filter((id) => id.length > 0);

    if (!ids.length) {
      this.updateTaskDeleteState();
      return;
    }

    const confirmed = confirm(`Delete ${ids.length} selected task template(s)?`);

    if (!confirmed) {
      return;
    }

    this.deletingTasks = true;
    this.errorMessage = '';

    try {
      const results = await Promise.allSettled(
        ids.map((id) => firstValueFrom(this.apiService.delete(`/template/${id}`))),
      );

      const failedCount = results.filter(
        (result) => result.status === 'rejected',
      ).length;

      if (failedCount > 0) {
        this.errorMessage = `${failedCount} task template(s) failed to delete.`;
      }

      this.loadTaskTemplates();
    } catch {
      this.errorMessage = 'Failed to delete selected task template(s).';
    } finally {
      this.deletingTasks = false;
    }
  }

  trackById(_: number, row: any): any {
    return row?.id;
  }

  disabledDelete = true;

  toggleRowChecked(row: any): void {
    row.checked = !row.checked;
    this.updateDeleteState();
  }

  async useTemplate(row: any): Promise<void> {
    if (this.usingId !== null || !this.canUse) {
      return;
    }

    const id = String(row?.id ?? '').trim();

    if (!id) {
      return;
    }

    const confirmed = confirm(`Create a new draft from template "${row?.name || id}"?`);

    if (!confirmed) {
      return;
    }

    this.usingId = Number(row?.id) || null;
    this.errorMessage = '';

    try {
      const response = await firstValueFrom(
        this.apiService.post(`/project/template/${id}/instantiate`, {}),
      );

      const draftId = String(response?.data?.id ?? '').trim();

      if (!draftId) {
        this.errorMessage = 'Failed to create draft from template.';
        return;
      }

      await this.router.navigate(['/project/create', draftId]);
    } catch (error: any) {
      this.errorMessage = error?.error?.message || 'Failed to create draft from template.';
    } finally {
      this.usingId = null;
    }
  }

  async deleteSelected(): Promise<void> {
    if (this.deleting || !this.canDelete) {
      return;
    }

    const selectedRows = this.rows.filter((row) => Boolean(row?.checked));

    if (!selectedRows.length) {
      this.updateDeleteState();
      return;
    }

    const ids = selectedRows
      .map((row) => String(row?.id || '').trim())
      .filter((id) => id.length > 0);

    if (!ids.length) {
      this.errorMessage = 'Selected rows contain invalid template id.';
      this.updateDeleteState();
      return;
    }

    const confirmed = confirm(`Delete ${ids.length} selected template(s)?`);

    if (!confirmed) {
      return;
    }

    this.deleting = true;
    this.errorMessage = '';

    try {
      const results = await Promise.allSettled(
        ids.map((id) => firstValueFrom(this.apiService.delete(`/project/template/${id}`))),
      );

      const failedCount = results.filter(
        (result) => result.status === 'rejected',
      ).length;

      if (failedCount > 0) {
        this.errorMessage = `${failedCount} template(s) failed to delete.`;
      }

      this.loadRows();
    } catch {
      this.errorMessage = 'Failed to delete selected template(s).';
    } finally {
      this.deleting = false;
    }
  }

  private updateDeleteState(): void {
    this.disabledDelete =
      this.deleting || !this.canDelete || !this.rows.some((row) => Boolean(row?.checked));
  }

  private updateTaskDeleteState(): void {
    this.disabledTaskDelete =
      this.deletingTasks || !this.canDelete || !this.taskRows.some((row) => Boolean(row?.checked));
  }
}
