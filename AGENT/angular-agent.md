# Agent: Angular 18 Builder — Thinktank Ticketing (Admin Frontend)

> 📌 **Dokumen ini adalah sumber kebenaran (single source of truth) untuk frontend Angular admin (`ng18`).**
> Terakhir di-sync dengan kode: **22 Desember 2026** (flag client `showTicketBalance` bisa di-edit Yes/No di form Client + modul attendance dipindahkan ke `frontEnd/absen-admin` + draft project + draft task + template project relasional + verification list scoped ke project team).
> Jika ada perubahan kode, dokumen ini **wajib** di-update pada sesi yang sama.
> AI agent lain **tidak perlu membaca ulang isi folder `ng18`** — baca dokumen ini dulu, lalu buka file spesifik hanya jika perlu detail implementasi.

---

## Current Scope (Tahap Sekarang)

- ✅ **Selesai**: Login/Logout/Relogin (JWT + access right), Layout admin (sidebar/navbar + search global + profil user).
- ✅ **Selesai**: Master Data (generic `master/:masterKey` + halaman khusus Product, Template, Ticket Categories), Client, Project, User.
- ✅ **Selesai**: Draft Project (`/project/create/:id`: auto-save, publish, delete) + Draft Task (add/edit/delete + drag-drop `projectSorting`).
- ✅ **Selesai**: Template Project relasional — "Convert to Template", list/manage template (read-only + delete), tombol **"Use"** (instantiate → draft baru), dan picker **"Template Master"** di `project-create` (apply template → header + users + contacts + ticket_draft ke draft yang sedang diedit).
- ✅ **Selesai**: Transaksi **Task / Case / Change Request** + log aktivitas + upload attachment + countdown SLA + submit verification.
- ✅ **Selesai**: Laporan (Task / Case / CR / Users), Rating, Ticket History, Ticket Balance History, User Login History, Verification.
- 📦 **Dipindahkan**: Attendance report (absen) — sebelumnya Attendance List/Summary/Dashboard di `/report/attendance/*` (module **7001**). Modul, route, dan menu sidebar **sudah dihapus dari `ng18`**; sekarang aplikasinya terpisah di `frontEnd/absen-admin` (lihat `frontEnd/absen-admin/AGENT/agent-absen-admin.md`).
- 🟡 **Sebagian**: Access right — guard `canAccessPage`/`canCreate`/`canUpdate`/`canDelete` sudah diterapkan di banyak halaman, namun sebagian modul belum tuntas. Lihat `AGENT/access-right-usage.md`.
- ⏳ **Belum ada**: Unit test menyeluruh (hanya 3 file `.spec.ts`), i18n, server-side pagination di frontend, refresh token.

### Konsep Inti Domain

- Semua entitas kerja (**Task, Case, Change Request**) disimpan backend di **satu tabel `ticket`**, dibedakan `ticketTypeId`: **1 = Task, 2 = Case, 3 = Change Request**.
- Task turunan Case/CR dibuat dari halaman detail Case/CR (`CaseCreateTaskModalComponent`) via `POST /cases/:id/tasks` atau `POST /change-requests/:id/tasks`.
- Status tiket `ticketStatusId >= 900` dianggap **closed** (UI memberi class `table-closed` / baris redup).
- SLA dihitung dari `responseDateTime` → `targetCompletationDateTime` (kolom `addHour`, `ticketSolutionTime`).
- Client (external user) & portalnya ada di aplikasi **terpisah**: `frontEnd/ng18-client` (di luar scope dokumen ini).
- **Client flag `showTicketBalance`** — kolom `client.showTicketBalance` `TINYINT(1) NOT NULL DEFAULT '0'` (ditambahkan via `ALTER TABLE client ... AFTER status`). Nilai `1` = tampilkan ticket balance. Ditampilkan di tabel **Client List** & **Client Detail** (`'Yes'` bila `1`, selain itu `'-'`), dan bisa di-edit (hanya `1`/`0` → select **Yes/No**) lewat modal **Update Client** (`client-detail`) dan **Create New Client** (`client-list`); payload create/update `/client` selalu mengirim `showTicketBalance` (dinormalisasi `Number(x) === 1 ? 1 : 0`). Flag ini dipakai **client portal `ng18-client`** untuk gate card **Ticket Balance** di `project-detail` (tampil hanya bila project punya `clientId` terdaftar dan `showTicketBalance = 1`); lihat `frontEnd/ng18-client/AI/agent-client.md`.
- Halaman **Project List** punya tabel **Draft Projects** (`presence = 4`) terpisah dari project published (`presence = 1`).
- **Project Create** (`/project/create/:id`) adalah editor draft project: auto-save (debounce 1 detik) + tab **Draft Tasks**, lalu **Publish** (`presence 4→1`) yang me-copy draft task ke tabel `ticket`.
- **Template Project** disimpan **relasional** (bukan JSON lama `template.json`): metadata `name`/`description`/`version` di tabel `template` (`tempateType='project'`), header project di `template_project` (dengan `templateId` → `template.id`), team di `template_project_users`, contact di `template_project_contact`, task blueprint di `template_project_ticket_draft`. Sudah **tidak memakai `presence = 100`**.
- **Attendance (absen)** dicatat pegawai lewat aplikasi terpisah `frontEnd/absen` (check-in/check-out + riwayat). Rekap admin (list per user, summary bulanan, dashboard harian) **tidak lagi di `ng18`** — sudah dipindah ke aplikasi terpisah `frontEnd/absen-admin` yang memakai endpoint `GET /attendance`, `GET /attendance/dashboard`, `GET /attendance/summary` dengan access right module **7001**.

---

## Tech Stack

| Komponen | Versi | Keterangan |
|---|---|---|
| Angular (CLI + build) | **18.2.14** | Standalone components (tanpa NgModule) |
| TypeScript | ~5.5.2 | `strict: true` + `strictTemplates: true` |
| @ng-bootstrap/ng-bootstrap | ^17.0.1 | Modal, Datepicker (Bootstrap 5) |
| Bootstrap CSS/JS | 5.3.8 | Via **CDN** di `index.html` |
| ngx-editor | ^18.0.0 | Rich text editor (WYSIWYG) |
| rxjs | ~7.8.0 | Observable, BehaviorSubject |
| socket.io-client | ^4.8.3 | Realtime notifikasi (event `notification`) |
| zone.js | ~0.14.10 | Change detection (BUKAN zoneless) |
| Icon | — | Bootstrap Icons + Material Symbols Outlined (CDN) |
| Testing | Karma + Jasmine | `ng test` |

> ⚠️ **Penting**: Project ini **standalone components** (bootstrap via `bootstrapApplication`, bukan `AppModule`). Tidak ada `*.module.ts` selain dependency. Routing memakai **hash location** (`/#/home`).

---

## Project Root & Repo

- Root project: `c:\nodejs\8thinktank-ticketing\frontEnd\ng18`
- Repository Git berada **di dalam folder `ng18/`** (bukan di root workspace).
- Struktur paralel: `frontEnd/ng18-client` = aplikasi portal **client** (Angular, terpisah); `frontEnd/absen` = aplikasi **attendance/absen** pegawai (Angular, terpisah). Dokumen ini khusus admin `ng18`.

---

## Cara Menjalankan (Scripts — `package.json`)

| Command | Fungsi |
|---|---|
| `npm start` | `ng serve` → dev server di `http://localhost:4200` |
| `npm run build` | Jalankan `prebuild` lalu `ng build` (output `dist/`) |
| `npm run watch` | `generate-build-info` + `ng build --watch --configuration development` |
| `npm test` | `ng test` (Karma/Jasmine) |
| `prebuild` (auto) | `node scripts/generate-build-info.js` → tulis `src/environments/build-info.ts` |

> `scripts/generate-build-info.js` menghasilkan `buildInfo.buildCode` berformat `YYMMDDHHmm` (timestamp build), ditampilkan sebagai label "Build xxxx" di sidebar/login.

---

## Environment & Konfigurasi Runtime

| File | Isi |
|---|---|
| `src/environments/environment.ts` | Production: baca global `apiBaseUrl` & `production` (dari `env.js`) |
| `src/environments/environment.development.ts` | Development: hardcode `apiBaseUrl = 'http://localhost:3000/api'` |
| `src/environments/build-info.ts` | **Auto-generated** (jangan edit manual) |
| `public/env/env.js` | Runtime config, dimuat via `<script src="./env/env.js"></script>` di `index.html` |

```js
// public/env/env.js  (contoh saat ini)
const apiBaseUrl = 'https://crm.co.id/api-dev';
const production = false;
```

Alur penting:
- `environment.ts` mendeklarasikan `declare var apiBaseUrl` dan `declare var production` — nilai datang dari **global** yang ditetapkan `env.js` sebelum `main.ts` dieksekusi.
- Saat `ng serve` / build `--configuration development`, `angular.json` melakukan `fileReplacements` → `environment.ts` diganti `environment.development.ts`.
- `apiBaseUrl` sudah menyertakan prefix API (backend `PREFIX_SERVER=/api`), jadi path di `ApiService` selalu diawali `/`.

---

## Arsitektur & Alur Bootstrap

```
index.html ──> (script env/env.js) ──> main.ts ──> bootstrapApplication(AppComponent, appConfig)
                                                        │
                                                        ├─ provideZoneChangeDetection({ eventCoalescing: true })
                                                        ├─ provideRouter(routes, withHashLocation())
                                                        └─ provideHttpClient(withInterceptors([authInterceptor]))
```

- `AppComponent` (root) hanya berisi `<router-outlet>`; di `ngOnInit` memanggil `authService.bootstrapSession()` (restore session dari localStorage) dan memasang `setInterval` yang **me-reload halaman tiap 55 menit**.
- `AdminLayoutComponent` adalah shell untuk semua halaman terproteksi: navbar atas (logo, search global, profil, logout) + sidebar (menu) + `<router-outlet>`.
- Session login bertahan saat refresh karena token disimpan di `localStorage` (bukan sessionStorage).

---

## Folder Structure (Kondisi Real)

```
src/
├── main.ts                       # bootstrapApplication(AppComponent, appConfig)
├── index.html                    # CDN bootstrap + env.js + font icons
├── styles.css                    # design tokens (:root) + style global
├── app/
│   ├── app.config.ts             # providers aplikasi
│   ├── app.routes.ts             # SEMUA route terpusat di sini
│   ├── app.component.ts          # root component
│   ├── core/
│   │   ├── services/             # api, auth, func, socket-notification
│   │   ├── guards/auth.guard.ts  # functional guard
│   │   ├── interceptors/auth.interceptor.ts
│   │   └── components/           # modal reusable (add-contact, case-create-task)
│   ├── layout/
│   │   ├── admin-layout/         # shell navbar + sidebar
│   │   └── not-found/            # halaman 404
│   └── features/
│       ├── auth/                 # login, logout, relogin
│       ├── home/                 # dashboard
│       ├── cases/                # case-list, case-detail (+countdown, upload)
│       ├── change-requests/      # change-request-list, change-request-detail
│       ├── task/                 # task-list, task-detail
│       ├── client/               # client-list, client-detail
│       ├── project/              # project-list, project-create, project-detail
│       ├── user/                 # user-list, user-detail, user-manage
│       ├── master/               # master-home, master-manage, master-product(+detail),
│       │                         #   master-template(+detail), master-ticket-categories(+detail)
│       ├── rating/               # rating-list
│       ├── reports/              # task-report, case-report, cr-report, users-report(+detail)
│       ├── verification/         # verification-list
│       ├── ticket-history/       # ticket-history-list
│       ├── ticket-balance-history/# ticket-balance-history-list
│       └── user-login-history/   # user-login-history-list
├── environments/                 # environment.ts, environment.development.ts, build-info.ts
public/
├── env/env.js                    # config runtime (apiBaseUrl, production)
├── favicon.ico / favicon.png / img/ / root.css
scripts/
└── generate-build-info.js        # prebuild script
```

> Nama file komponen memakai pola: `<fitur>-<list|detail|manage|create>.component.{ts,html,css}`. Detail transaksi (case/CR/task) punya helper lokal: `countdown.component.ts`, `upload.service.ts`, `upload.model.ts`.

---

## Routing Table (`app.routes.ts`)

Route publik:

| Path | Component |
|---|---|
| `/login` | `LoginComponent` |
| `/relogin` | `ReloginComponent` |
| `**` | `NotFoundComponent` |

Route terproteksi (children `AdminLayoutComponent`, `canActivate: [authGuard]`):

| Path | Component | Catatan |
|---|---|---|
| `''` | redirect → `home` | |
| `/home` | `HomeComponent` | dashboard |
| `/clients`, `/clients/:id` | `ClientListComponent`, `ClientDetailComponent` | |
| `/users`, `/users/:id` | `UserListComponent`, `UserDetailComponent` | |
| `/projects` | `ProjectListComponent` | |
| `/project/create/:id` | `ProjectCreateComponent` | Buat/publish project dari draft (`presence=4` → `1`) |
| `/project/:id` | `ProjectDetailComponent` | |
| `/tasks`, `/tasks/:id` | `TaskListComponent`, `TaskDetailComponent` | `description` & `taskSolution` tampil **hanya HTML publish** (klik → modal `RichContentEditorComponent`, draft autosave, publish manual) |
| `/cases`, `/cases/:id` | `CaseListComponent`, `CaseDetailComponent` | `description` & `taskSolution` (Case Solution) publish-only: klik preview → modal `RichContentEditorComponent` (draft autosave, publish manual) |
| `/change-requests`, `/change-requests/:id` | `ChangeRequestListComponent`, `ChangeRequestDetailComponent` | |
| `/rating` | `RatingListComponent` | |
| `/verification` | `VerificationListComponent` | Hanya case dari project yang **team-nya melibatkan user login** (`project_users`) — request list mengirim `matchProjectTeam=1`; detail/aksi non-team → `403` |
| `/report/task` | `TaskReportComponent` | |
| `/report/cases` | `CaseReportComponent` | |
| `/report/change-requests` | `CrReportComponent` | |
| `/report/users`, `/report/users/:id` | `UsersReportComponent`, `UserDetailReportComponent` | |
| `/user-login-history` | `UserLoginHistoryListComponent` | |
| `/ticket-balance-history` | `TicketBalanceHistoryListComponent` | |
| `/ticket` | `TicketHistoryListComponent` | path tanpa "history" |
| `/master` | `MasterHomeComponent` | daftar master |
| `/master-ticket-categories`, `/:id` | `MasterTicketCategoriesComponent`, `MasterTicketCategoryDetailComponent` | |
| `/master-product`, `/:id` | `MasterProductComponent`, `MasterProductDetailComponent` | |
| `/master-template`, `/:id` | `MasterTemplateComponent`, `MasterTemplateDetailComponent` | |
| `/master/:masterKey` | `MasterManageComponent` | generic CRUD (harus ditaruh **terakhir**) |

> ⚠️ `master/:masterKey` HARUS tetap menjadi route child terakhir agar tidak menutupi route `master-*` yang spesifik.
> Ada komponen yang **ada tapi tidak ter-registrasi di route**: `features/auth/logout`, `features/user/user-manage` (legacy/belum dipakai; logout dijalankan dari tombol di admin-layout via `authService.logout()`).

---

## Core Services & Tanggung Jawab

### `ApiService` (`core/services/api.service.ts`)
Wrapper `HttpClient`. **Semua** request API wajib lewat service ini.
```ts
get(path, query?) / post(path, body) / put(path, body) / delete(path)
```
- Otomatis menambahkan `environment.apiBaseUrl` di depan path.
- `buildParams()` membuang query bernilai `undefined`/`null`/`''`.

### `AuthService` (`core/services/auth.service.ts`)
Satu-satunya tempat membaca JWT, user, dan access right.
- Key localStorage: `8tt_auth_token` (token) & `8tt_auth_user` (user). Ada migrasi otomatis dari key lama `tt_auth_token`/`tt_auth_user`.
- API: `login()`, `fetchMe()`, `logout()`, `bootstrapSession()`.
- State user: `currentUser$` (BehaviorSubject) + getter `currentUser`, `isAuthenticated`, `token`.
- Helper: `initials(name)`, `decodeToken()`, `getAccessRights()`, `hasModuleAccess(moduleId)`, `hasPermission(moduleId, 'c'|'r'|'u'|'d')`.
- Endpoint auth: `POST /auth/login`, `GET /auth/me`.

### `FuncService` (`core/services/func.service.ts`)
Utility kecil, contoh `toMySQLDateTime(date)` → `YYYY-MM-DD HH:mm:ss`.

### `SocketNotificationService` (`core/services/socket-notification.service.ts`)
Socket.io client. Menghubungkan ke `environment.apiBaseUrl` (tanpa `/api`).
- `emitReloadAction()` → kirim `{ action: 'reload' }`.
- `onReloadAction()` → subscribe event `notification` ber-`action === 'reload'` (dipakai admin-layout untuk refresh badge).

### Guard & Interceptor (functional)
- `auth.guard.ts` → `isAuthenticated ? true : createUrlTree(['/login'])`.
- `auth.interceptor.ts` → clone request + header `Authorization: Bearer <token>` bila token ada.

---

## Access Right (moduleId & Permission)

- Hak akses berasal dari **JWT** property `accessRights` (array `{ moduleId, c, r, u, d }`), role-based.
- Guard halaman & tombol memakai pola getter (lihat `AGENT/access-right-usage.md` untuk detail + checklist).

Mapping moduleId (sumber: tabel `module` DB — sinkron ulang bila ada modul baru):

| moduleId | Module |
|---|---|
| 1001 | Industry |
| 1002 | Product |
| 1003 | Project Type |
| 1004 | Project Billeable |
| 1005 | Ticket Categories / Group Phase |
| 1006 | User Auth Level |
| 1007 | Global Setting |
| 1008 | Ticket Severity / Respond Time |
| 1009 | Ticket Solution Time |
| 1010 | Template |
| 2000 | Home |
| 2001 | Projects |
| 2002 | Clients |
| 2003 | Contacts |
| 2004 | Users |
| 2005 | Rating |
| 5005 | Tasks |
| 5006 | Cases |
| 5007 | Change Requests |
| 5106 | Case Verification |
| 6000 | Login History |
| 6001 | Ticket Balance |
| 6002 | Activity Log |
| 7001 | Attendance (**bukan** halaman `ng18`; dipakai `frontEnd/absen-admin`) |

> Menu sidebar (`admin-layout.component.ts`) menyimpan `moduleId` di tiap item dan difilter via `filterMenusByAccess()` menggunakan `hasPermission(moduleId, 'r')`.

---

## Pola & Konvensi Kode (WAJIB)

1. **Standalone components** — setiap component `standalone: true` + daftar `imports: [...]` eksplisit.
2. **DI pakai `inject()`** (bukan constructor), kecuali butuh `NgbActiveModal` (constructor injection).
3. **Template-Driven Forms** (`FormsModule` + `NgForm`) — **bukan** Reactive Forms. Form state di objek `formModel`.
4. **HTTP call wajib `<any>`** — tidak membuat interface untuk response API (lihat `AGENT/angular18-rules.md`).
5. **Back selalu `history.back()`**.
6. **Modal** pakai `NgbModal` (`this.modalService.open(templateRef, { size, centered, backdrop })`), simpan `NgbModalRef`.
7. **Datepicker** pakai `NgbDatepickerModule` + `NgbDateStruct { year, month, day }` (bukan string).
8. **Rich text** — `description` & `taskSolution` (Task/Case) pakai `RichContentEditorComponent` (Editor.js) di modal; `ngx-editor` (`new Editor()`, `Toolbar`, `editor.destroy()` di `ngOnDestroy`) hanya untuk editor yang belum dimigrasi (mis. editor aktivitas `editor3` di case-detail).
9. **Konfirmasi/notifikasi** sederhana: `confirm()` untuk hapus, `alert()` untuk error (belum ada toast terstandar).
10. **Error handling**: `error?.error?.message || 'fallback'`. Response envelope backend `{ data, message }`.
11. **State flags standar**: `loading`, `saving`, `deleting`, `message`, `errorMessage`, `warningMessage`, `rows`, `formModel`.
12. **Naming method**: `loadXxx()`, `saveXxx()`, `openXxxModal()`, `closeModal()`, `defaultForm()`, `trackById()`, `goToDetail()`, `goBack()`.
13. **Prefix selector**: `app-` (`app-client-list`, `app-case-detail`, dst).
14. Format kode mengikuti `.editorconfig`: indent 2 spasi, single quote, final newline, trim trailing whitespace.
15. **Flag boolean `TINYINT(1)`** (mis. `client.showTicketBalance`, `client.status`) di form memakai `<select>` dengan `[ngValue]="1"` / `[ngValue]="0"` (label Yes/No atau Active/Inactive) — bukan checkbox — dan payload dinormalisasi `Number(x) === 1 ? 1 : 0` karena MySQL mengembalikan kolom ini sebagai angka.

### Guard pola halaman (contoh nyata)
```ts
readonly moduleId = 5006; // Cases
get canAccessPage() { return this.authService.hasPermission(this.moduleId, 'r'); }
get canUpdate()    { return this.authService.hasPermission(this.moduleId, 'u'); }
get canDelete()    { return this.authService.hasPermission(this.moduleId, 'd'); }
```
- Cek `canAccessPage` di awal `ngOnInit` (skip load bila `false`).
- Bungkus konten HTML dengan `@if (!canAccessPage) { ... } @else { ... }`, tombol aksi dengan `@if (canCreate)` dsb.

---

## Pola Integrasi API (Endpoint yang dipakai)

Backend ada di repo terpisah (`server/`, lihat `server/AI-AGENT/agent-server.md`). Semua route backend berprefix `/api` (atau `/api-dev` di env.js).

Contoh endpoint yang dipanggil frontend:
- Auth: `POST /auth/login`, `GET /auth/me`
- CRUD: `/client`, `/client/:id`, `/user`, `/user/:id`, `/user/:id/password`, `/project`, `/project/contact`
- Project draft: `POST /project/draft`, `GET /project/drafts`, `PUT /project/:id` (publish `presence:1`)
- Draft task: `GET/POST /project/draftTasks`, `PUT /project/draftTasks/reorder`, `PUT/DELETE /project/draftTasks/:id`
- Project template: `GET /project/templates`, `POST /project/:id/template` (save-as-template), `POST /project/template/:id/instantiate` (buat draft baru dari template), `POST /project/:id/apply-template/:templateId` (apply template ke draft yang ada), `DELETE /project/template/:id`
- Transaksi: `/tasks`, `/cases`, `/change-requests` (+ `/:id`, `/:id/logs`, `/:id/tasks`, `/:id/submitInProgress`, `/:id/submitVerification`)
- Rich content Task (Editor.js): `GET/PUT /ticket/:id/content/:field`, `POST /ticket/:id/content/:field/publish`, `POST /ticket/:id/content/:field/image` (`field` = `description` \| `taskSolution`)
- Master: `/master/:masterKey` (+ `/:id`), `/master/industry`, `/master/module`, `/master/user-access-right`, `/master/searchTickets`, `/master/loadbBadge`
- Attendance (endpoint dipakai aplikasi terpisah `frontEnd/absen-admin`, **bukan** `ng18`): `GET /attendance`, `GET /attendance/dashboard`, `GET /attendance/summary`
- Upload: `POST /upload` (multipart/form-data)

Payload **Client** (`POST /client`, `PUT /client/:id`): `{ code, name, address, IndustryId, status, showTicketBalance }`. `status` dan `showTicketBalance` wajib `0`/`1` — server (`server/modules/client/client.service.js`) memvalidasi `validateStatus` / `validateFlag` dan membalas `400` bila bukan.

Pola save di halaman transaksi (Case/CR/Task):
1. `loadTaskDetail()` + `loadTaskDetailLog()` + `loadRelatedTasks()` di `ngOnInit`.
2. Simpan via `apiService.put/post(...)`, lalu `loadTaskDetail()` ulang.
3. Setelah sukses → `socketNotificationService.emitReloadAction()` agar halaman/user lain ikut refresh.

### Rich Content Editor.js — `shared/ui/rich-content-editor`

`RichContentEditorComponent` (standalone) dipakai di `/tasks/:id` **dan** `/cases/:id` untuk `description` **dan** `taskSolution` (Case Solution) — keduanya lewat modal: halaman hanya merender HTML publish.

- **Input**: `ticketId` (required), `field` (`description` | `taskSolution`, required), `editable` (mode lihat vs edit), `canPublish`, `initialHtml` (fallback HTML publish dari parent), `placeholder`, `autoSave` (default `false`), `autoSaveDelay` (default `1500` ms), `showActions` (default `true`; `false` = sembunyikan tombol Save draft/Publish bawaan).
- **Output**: `published` `{ field, json, html }`, `draftSaved` `{ field, json }`, `editRequested` (klik area preview → parent `startEdit()`).
- **Method publik**: `saveDraft({ silent? })`, `publish()`, `flushPendingAutoSave()` (menyimpan draft tertunda; dipanggil parent sebelum menutup modal).
- **Load**: `GET /ticket/:id/content/:field` → JSON di-render ke Editor.js (bila ada); mode lihat memakai `html` publish (`[innerHTML]`, sehingga iframe embed dibuang sanitizer Angular).
- **Save draft** → `PUT /ticket/:id/content/:field` body `{ json }`; server set `*Published = 0` dan **tidak** mengubah HTML publish.
- **Autosave** (`autoSave = true`): `onChange` Editor.js di-debounce (`autoSaveDelay`), status tampil di header (`Menunggu autosave...` → `Menyimpan draft...` → `Draft tersimpan otomatis`). Autosave hanya menyimpan **draft**; publish tetap manual.
- **Publish** → save draft lalu `POST /ticket/:id/content/:field/publish`; server render + sanitize, parent memperbarui `formModel.description`/`taskSolution` dengan `html` hasil publish.
- **Image tool / upload gambar** — uploader kustom `buildImageUploader()` di komponen:
  - `uploadByFile` → `POST /ticket/:id/content/:field/image` (multipart field **`image`**, max 5MB) → file tersimpan di `server/uploads/`. Server membalas `{ data: { url } }`, komponen mengubahnya jadi `{ success: 1, file: { url } }` untuk Editor.js.
  - Kedua method uploader **wajib** arrow function (bukan method biasa): Image tool memanggil `uploadByFile` secara **detached** (`const r = uploader.uploadByFile; r(file)`) sehingga `this` hilang dan upload gagal tanpa pesan.
  - Sebelum dikirim, blob dinormalisasi (`prepareImageFile`): bila `file.type` kosong (umum pada paste clipboard) tipe dideteksi dari **magic bytes** (PNG/JPEG/GIF/WEBP, sama seperti `editor-test/server.js`) dan nama file selalu diberi ekstensi — server memakai `path.extname()` untuk nama simpan & `Content-Type`.
  - `uploadByUrl` untuk `<img src="...">` hasil paste: `data:` / `blob:` **diunggah** ke endpoint yang sama (jangan simpan base64 di draft JSON — draft membengkak & sanitizer server membuang `src` data URL saat publish); URL `http(s)` pihak ketiga dibiarkan **hotlink** (backend tidak menarik URL sembarang → hindari SSRF; fetch lintas origin dari browser juga gagal karena CORS).
  - **Paste dari clipboard**: file dengan MIME `image/*` ditangani Editor.js sendiri (preview + preloader bawaan tool). File yang `type`-nya kosong/tidak dikenal di-*intercept* listener capture `document` (`handlePasteCapture`, hanya bila target di dalam holder) → upload → `editor.blocks.insert('image', …)`. Tanpa fallback ini paste seperti itu berakhir tanpa blok sama sekali.
  - Selama upload berjalan `uploadingImages` = `true`: template menampilkan "Mengunggah gambar...", tombol Save draft/Publish terkunci (termasuk tombol Publish di modal `task-detail` & `case-detail`), dan autosave **ditahan** (blok Image masih berisi preview base64) lalu dilanjutkan otomatis setelah upload selesai. `flushPendingAutoSave()` (dipanggil parent saat modal ditutup) ikut menunggu upload lewat `waitForUploads()` — maksimal 20 detik — supaya draft tidak tersimpan dengan `url: ''`.
- Semua perilaku ini **per `field`**: `description` dan `taskSolution` memakai komponen & endpoint yang sama (`/ticket/:id/content/:field/image`), jadi paste gambar di modal Task Solution / Case Solution identik dengan Description.
  - Kegagalan upload ditampilkan apa adanya di `errorMessage` (413 file > 5MB, 400 tipe/field salah, 401 token) — Image tool sendiri hanya menampilkan "Couldn't upload image".
- Config tool ada di `editorjs-tools.config.ts` (versi dipin di `package.json`: `@editorjs/editorjs@2.30.7` + tools). Tool tanpa deklarasi tipe dideklarasikan di `editorjs-tools.d.ts`.
- Editor diinisialisasi **lazy** saat pertama masuk mode edit (holder selalu ada tapi `d-none` saat mode lihat) agar pengukuran lebar Editor.js benar; di modal ada `setTimeout` satu tick sebelum init.

**Pola modal di `/tasks/:id` & `/cases/:id` (description & taskSolution)** — halaman **tidak** menampilkan editor, hanya HTML publish. Keduanya memakai pola identik, hanya nama field/method berbeda (`Description*` vs `TaskSolution*`). Method dipakai berpasangan:

| Bagian | `description` | `taskSolution` |
|---|---|---|
| Buka modal | `openDescriptionEditor(tpl)` | `openTaskSolutionEditor(tpl)` |
| Tutup (flush draft) | `closeDescriptionEditor(modal, editor)` | `closeTaskSolutionEditor(modal, editor)` |
| Publish | `publishDescription(editor)` | `publishTaskSolution(editor)` |
| Setelah publish | `onDescriptionPublished($event, modal)` | `onTaskSolutionPublished($event, modal)` |

```html
<!-- preview: hanya html publish, klik -> modal -->
<div class="rich-content-published border rounded p-2"
     (click)="openDescriptionEditor(descriptionEditorModal)"
     [innerHTML]="formModel.description"></div>

<ng-template #descriptionEditorModal let-modal>
  <div class="modal-body">
    <app-rich-content-editor #descriptionEditor [ticketId]="taskId" field="description"
      [editable]="true" [autoSave]="true" [showActions]="false"
      [canPublish]="canUpdate && !isTaskClosed" [initialHtml]="formModel.description"
      (published)="onDescriptionPublished($event, modal)"></app-rich-content-editor>
  </div>
  <div class="modal-footer">
    <button type="button" (click)="closeDescriptionEditor(modal, descriptionEditor)">Close</button>
    <button type="button" (click)="publishDescription(descriptionEditor)">Publish</button>
  </div>
</ng-template>
```

- `open*Editor(tpl)` → `openRichContentModal(tpl)` = `NgbModal.open(tpl, { size: 'xl', scrollable: true, modalDialogClass: 'rich-content-modal-dialog', backdrop: 'static', keyboard: false })`; hanya jika `canUpdate && !isTaskClosed` (task) / `canEditContent` (case) dan tidak ada modal rich-content lain yang terbuka (`hasOpenContentModal`).
  - `scrollable: true` → class `.modal-dialog-scrollable` (header/footer tetap, body yang scroll).
  - `modalDialogClass: 'rich-content-modal-dialog'` → dialog setinggi **95vh** (`.modal-content` 100%, margin atas/bawah 2.5vh). Style-nya **global** di `src/styles.css` karena `.modal-dialog` dibuat ng-bootstrap di luar komponen, jadi component CSS tidak menjangkaunya.
- `close*Editor(modal, editor)` → `await editor.flushPendingAutoSave()` lalu `modal.close()`.
- `on*Published(event, modal)` → parent `onContentPublished(field, event)` (update `formModel`/`task`) & `modal.close()`.
- Setelah publish, `formModel.description`/`formModel.taskSolution` berisi HTML publish → preview di halaman langsung berubah; draft yang belum dipublish **tidak** muncul di halaman.
- ⚠️ Jangan kirim `description`/`taskSolution` kosong ke legacy `PUT /ticket/:id` — server menulis kedua kolom itu **tanpa syarat** (HTML publish akan terhapus).

**Pola yang sama di `/cases/:id`** — `CaseDetailComponent` memakai pasangan method identik (`openDescriptionEditor` / `closeDescriptionEditor` / `publishDescription` / `onDescriptionPublished`, dan versi `TaskSolution`), helper modal privat yang sama (`hasOpenContentModal`, `openRichContentModal`, `closeRichContentModal`, `publishRichContent`, `handleContentModalPublished`), dan `<ng-template #descriptionEditorModal>` / `<ng-template #taskSolutionEditorModal>`. Bedanya hanya gate-nya: getter `canEditContent` (= `this.canUpdate && !this.isCaseClosed && !!this.taskId`) dipakai untuk link Edit, class klik, `[canPublish]`, dan tombol Publish.

- NgxEditor (`editor1`/`editor2`) sudah **dihapus** dari `case-detail`; tinggal `editor3` untuk Description di modal Add Activity. Jangan menambah `ngx-editor` untuk description/case solution — pakai modal rich content.
- Endpoint-nya tetap `/ticket/:id/content/:field` (case adalah ticket `ticketTypeId = 2`); **tidak ada** endpoint khusus `/cases/:id/content`. Route itu hanya butuh bearer token, jadi user modul Case (5006) bisa memakainya.
- ⚠️ `updateTask()` di `case-detail` juga mengirim `description`/`taskSolution` ke legacy `PUT /cases/:id`; `onContentPublished` menulis HTML publish ke `formModel` + `task` supaya nilai itu tidak kosong saat Save.
- Validasi "Case Solution is requirement*" memakai getter `hasCaseSolutionContent` → `removeHtmlTags()` yang **menghitung `img`/`iframe`/`video`/`audio`/`embed`/`object`/`svg` sebagai konten** (mengembalikan `'[media]'` bila tanpa teks). Tanpa ini, Case Solution yang isinya hanya screenshot hasil paste akan dianggap kosong. Jangan mengembalikan `textContent` mentah lagi.

---

## Known Issues & Risiko

| Level | Isu | Lokasi |
|---|---|---|
| 🔴 Tinggi | `upload.service.ts` **hardcode** `apiUrl = 'http://localhost:3000'` (bukan `environment.apiBaseUrl`) | `case-detail`, `change-request-detail`, `task-detail` |
| 🟡 Sedang | `updateTask` mengirim `description`/`taskSolution` apa adanya (server menulis tanpa syarat) — jangan pernah kirim nilai kosong | `task-detail.component.ts`, `case-detail.component.ts` (`updateTask`) |
| 🟡 Sedang | `AppComponent` auto-reload tiap 55 menit (`window.location.reload()`) | `app.component.ts` |
| 🟡 Sedang | Unit test belum ada (hanya 3 `.spec.ts`: logout, relogin, not-found) | seluruh app |
| 🟡 Sedang | Access right belum tuntas di beberapa modul (Rating, Login History, Contacts) | `AGENT/access-right-usage.md` |
| 🟡 Sedang | `public/root.css` (design tokens) duplikat dengan `src/styles.css` `:root` | `public/root.css` |
| 🟢 Rendah | Banyak `console.log` debug tersisa | berbagai komponen |
| 🟢 Rendah | Gambar dari URL `http(s)` (paste `<img>`/URL di teks) tetap **hotlink**, tidak dicerminkan ke `server/uploads` — mirror by URL butuh guard SSRF di backend | `rich-content-editor.component.ts` (`uploadImageFromUrl`) |
| 🟢 Rendah | `client-portal`/`upload.service.ts` (3 salinan) memakai `POST /upload` yang **tidak ada** di server; upload yang berfungsi hanya lewat endpoint per-modul | `features/*/upload.service.ts` |
| 🟢 Rendah | Notifikasi sukses/gagal belum terstandar (masih `alert()`/`confirm()`) | seluruh app |
| 🟢 Rendah | Komponen `logout` & `user-manage` ada tapi tidak ter-registrasi di route (dead code) | `features/auth/logout`, `features/user/user-manage` |

---

## Instruksi Eksekusi AI Agent

1. **Baca dokumen ini dulu** sebelum mengubah kode. Ini mencerminkan kondisi kode terkini.
2. Ikuti **aturan wajib** di `AGENT/angular18-rules.md` (no `loadChildren`, HTTP `<any>`, Template-Driven Form, `history.back()`, prefix `8tt_` localStorage, dll).
3. Saat menambah halaman baru: buat folder `src/app/features/<fitur>/<halaman>/` (file `*.component.ts/html/css`), lalu daftarkan di `app.routes.ts` di dalam children `AdminLayoutComponent` (sebelum `master/:masterKey`).
4. Saat menambah menu sidebar: tambahkan entry di `moduleMenus`/`reportMenus`/`auditMenus`/`masterMenus` di `admin-layout.component.ts` (sertakan `moduleId` bila ada access right).
5. Terapkan guard access right (getter `canAccessPage`/`canCreate`/`canUpdate`/`canDelete`) di TS **dan** HTML. Jangan hanya mengandalkan UI — backend tetap harus memproteksi route.
6. Semua request API lewat `ApiService`; jangan panggil `HttpClient` langsung dari component kecuali benar-benar perlu (upload progress adalah pengecualian).
7. Jangan mengubah kontrak API backend tanpa instruksi eksplisit; jika backend berubah, sinkronkan ke **dokumen ini** juga.
8. Verifikasi setelah edit: jalankan `npm run build` (atau minimal `npx tsc --noEmit -p tsconfig.app.json`) untuk memastikan tidak ada error TS/template.
9. Jika menemukan ketidaksesuaian dokumen vs kode, **perbaiki dokumennya**, bukan hanya kodenya.
10. Jangan commit secret (token, password) ke dokumentasi; jangan edit `build-info.ts` manual.

---

## Referensi Dokumen Terkait

| File | Isi |
|---|---|
| `AGENT/angular-agent.md` | Dokumen ini — panduan arsitektur & konvensi frontend Angular |
| `AGENT/angular18-rules.md` | Aturan wajib pengembangan Angular proyek |
| `AGENT/access-right-usage.md` | Panduan + checklist penerapan access right (moduleId & guard) |
| `AGENT/access-right-contract.md` | Kontrak data access right (4 tabel backend) |
| `AGENT/todo-angular.md` | Todo list per phase |
| `AGENT/revisi.md` | Catatan revisi domain (user/client/project) |
| `server/AI-AGENT/agent-server.md` | Panduan backend (Express 5) — pasangan dari frontend ini |
| `frontEnd/ng18/README.md` | README bawaan Angular CLI |
| `frontEnd/absen-admin/AGENT/agent-absen-admin.md` | Dokumen aplikasi **attendance (absen)** yang dipisah dari `ng18` |






