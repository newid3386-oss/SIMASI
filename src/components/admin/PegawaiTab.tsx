import React, { lazy, Suspense } from 'react';
import { AlertCircle, CalendarClock, FileSpreadsheet, Plus, Search, ShieldCheck, Trash2, UserCheck } from 'lucide-react';
import { DAY_KEYS, DAY_LABELS, DayKey, UserRole } from '../../types';
import { formatRoleLabel } from '../../utils/attendance';
import { AdminPanelContext } from './useAdminPanel';

const PegawaiImportPanel = lazy(() => import('../PegawaiImportPanel'));

export default function PegawaiTab({ ctx }: { ctx: AdminPanelContext }) {
  const { profile, config, pegawai, users, darkMode, onRefresh, onToast, canManageAdmin, canManageDelegation, isSuper, unitOptions, filteredPegawai, pegawaiStatusCounts, cardClass, inputClass, muted, handleExportPegawaiExcel, handleSaveEmp, handleTogglePegawaiStatus, handleConfirmUserAction, empForm, setEmpForm, savingEmp, empFormError, empSearch, setEmpSearch, empUnitFilter, setEmpUnitFilter, empStatusFilter, setEmpStatusFilter, showImportPanel, setShowImportPanel, togglingPegawaiId, pendingUserAction, setPendingUserAction, applyingUserAction, activeDelegation, approvalDelegation, delegationForm, setDelegationForm, savingDelegation, delegationFormError, handleSaveDelegation, handleRevokeDelegation, staffShifts, shiftForm, setShiftForm, savingShifts, shiftFormError, resetShiftForm, handleEditStaffShift, handleSaveStaffShift, handleToggleStaffShiftActive, handleDeleteStaffShift } = ctx;
  return (
        <div className="space-y-6">
          {canManageAdmin && (
            <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <h3 className="text-lg font-bold">
                  {empForm.pegawaiId ? 'Edit Data Pegawai' : 'Tambah Data Pegawai'}
                </h3>
                <button
                  type="button"
                  onClick={() => setShowImportPanel(v => !v)}
                  className={`px-4 py-2 rounded-xl text-xs font-bold inline-flex items-center gap-1.5 border transition ${
                    showImportPanel
                      ? 'bg-emerald-700 text-white border-emerald-700'
                      : darkMode
                        ? 'bg-slate-800 border-slate-700 text-slate-100 hover:bg-slate-700'
                        : 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                  }`}
                >
                  <FileSpreadsheet className="w-4 h-4" />
                  {showImportPanel ? 'Tutup Impor Massal' : 'Impor CSV / Excel'}
                </button>
              </div>
              {showImportPanel && (
                <Suspense fallback={<div className="h-36 rounded-2xl bg-slate-100 dark:bg-slate-800/50 animate-pulse" />}>
                  <PegawaiImportPanel
                    profile={profile}
                    config={config}
                    existingPegawai={pegawai}
                    darkMode={darkMode}
                    onImported={() => onRefresh(['pegawai', 'audit'])}
                    onClose={() => setShowImportPanel(false)}
                    onToast={onToast}
                  />
                </Suspense>
              )}
              <form onSubmit={handleSaveEmp} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                <input
                  type="text"
                  placeholder="Nama Lengkap *"
                  value={empForm.nama}
                  onChange={e => setEmpForm({ ...empForm, nama: e.target.value })}
                  required
                  className={inputClass}
                />
                <input
                  type="text"
                  placeholder="NIP / NIK *"
                  value={empForm.nipNik}
                  onChange={e => setEmpForm({ ...empForm, nipNik: e.target.value })}
                  required
                  className={inputClass}
                />
                <input
                  type="text"
                  placeholder="Jabatan"
                  value={empForm.jabatan}
                  onChange={e => setEmpForm({ ...empForm, jabatan: e.target.value })}
                  className={inputClass}
                />
                <input
                  type="text"
                  placeholder="Unit Kerja (mis. Dewan Guru)"
                  value={empForm.unit}
                  onChange={e => setEmpForm({ ...empForm, unit: e.target.value })}
                  className={inputClass}
                />
                <input
                  type="email"
                  placeholder="Email"
                  value={empForm.email}
                  onChange={e => setEmpForm({ ...empForm, email: e.target.value })}
                  className={inputClass}
                />
                <input
                  type="text"
                  placeholder="No. Telepon"
                  value={empForm.telepon}
                  onChange={e => setEmpForm({ ...empForm, telepon: e.target.value })}
                  className={inputClass}
                />
                <div className="sm:col-span-2 lg:col-span-3 space-y-3">
                  {empFormError && (
                    <div
                      role="alert"
                      className={`p-3 rounded-xl border text-xs flex items-start gap-2 ${
                        darkMode
                          ? 'bg-red-950/40 border-red-800 text-red-200'
                          : 'bg-red-50 border-red-300 text-red-800'
                      }`}
                    >
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                      <span className="font-semibold">{empFormError}</span>
                    </div>
                  )}
                  <div className="flex gap-2">
                    <button
                      type="submit"
                      disabled={savingEmp}
                      className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-sm font-bold inline-flex items-center gap-1.5"
                    >
                      <Plus className="w-4 h-4" />{' '}
                      {savingEmp
                        ? 'Menyimpan...'
                        : empForm.pegawaiId
                          ? 'Simpan Perubahan'
                          : 'Tambah Pegawai'}
                    </button>
                    {empForm.pegawaiId && (
                      <button
                        type="button"
                        disabled={savingEmp}
                        onClick={() =>
                          setEmpForm({
                            pegawaiId: '',
                            userId: '',
                            nama: '',
                            nipNik: '',
                            jabatan: '',
                            unit: 'Dewan Guru',
                            email: '',
                            telepon: '',
                            status: 'AKTIF'
                          })
                        }
                        className="px-4 py-2.5 bg-slate-200 text-slate-800 hover:bg-slate-300 disabled:opacity-50 rounded-xl text-sm font-bold"
                      >
                        Batal
                      </button>
                    )}
                  </div>
                </div>
              </form>
            </div>
          )}

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 overflow-x-auto ${cardClass}`}>
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
              <div>
                <h3 className="text-lg font-bold">Daftar Data Pegawai</h3>
                <p className={`text-xs tabular-nums ${muted}`}>
                  Aktif: <strong className="text-emerald-600">{pegawaiStatusCounts.aktif}</strong> • Nonaktif:{' '}
                  <strong className="text-slate-500">{pegawaiStatusCounts.nonaktif}</strong> • Total: {pegawaiStatusCounts.total}. Pegawai nonaktif tidak masuk hitungan monitoring & rekap harian.
                </p>
              </div>
              <button
                type="button"
                onClick={handleExportPegawaiExcel}
                disabled={filteredPegawai.length === 0}
                className="px-4 py-2 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-50 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap self-start sm:self-auto"
              >
                <FileSpreadsheet className="w-4 h-4" /> Ekspor Excel (.xlsx)
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="relative">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
                <input
                  type="text"
                  value={empSearch}
                  onChange={e => setEmpSearch(e.target.value)}
                  placeholder="Cari nama, NIP, atau jabatan..."
                  className={`${inputClass} pl-9`}
                />
              </div>
              <select
                aria-label="Filter unit pegawai"
                value={empUnitFilter}
                onChange={e => setEmpUnitFilter(e.target.value)}
                className={inputClass}
              >
                <option value="ALL">Semua Unit Kerja</option>
                {unitOptions.map(u => (
                  <option key={u} value={u}>
                    {u}
                  </option>
                ))}
              </select>
              <select
                aria-label="Filter status pegawai"
                value={empStatusFilter}
                onChange={e => setEmpStatusFilter(e.target.value as 'ALL' | 'AKTIF' | 'NONAKTIF')}
                className={inputClass}
              >
                <option value="ALL">Semua Status ({pegawaiStatusCounts.total})</option>
                <option value="AKTIF">Aktif ({pegawaiStatusCounts.aktif})</option>
                <option value="NONAKTIF">Nonaktif ({pegawaiStatusCounts.nonaktif})</option>
              </select>
            </div>

            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className={`border-b text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                  <th className="p-3">Nama</th>
                  <th className="p-3">NIP / NIK</th>
                  <th className="p-3">Jabatan</th>
                  <th className="p-3">Unit</th>
                  <th className="p-3">Status</th>
                  {canManageAdmin && <th className="p-3 text-right">Aksi</th>}
                </tr>
              </thead>
              <tbody>
                {filteredPegawai.length === 0 ? (
                  <tr>
                    <td colSpan={6} className={`p-5 text-center ${muted}`}>
                      {pegawai.length === 0
                        ? 'Belum ada data pegawai.'
                        : 'Tidak ada data pegawai yang sesuai filter.'}
                    </td>
                  </tr>
                ) : (
                  filteredPegawai.map(p => (
                    <tr
                      key={p.pegawaiId}
                      className={`border-b ${
                        darkMode ? 'border-slate-800' : 'border-slate-100'
                      } ${p.status === 'NONAKTIF' ? 'opacity-65' : ''}`}
                    >
                      <td className="p-3 font-semibold">{p.nama}</td>
                      <td className="p-3 font-mono text-xs tabular-nums">{p.nipNik}</td>
                      <td className="p-3 text-xs">{p.jabatan}</td>
                      <td className="p-3 text-xs">{p.unit}</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            p.status === 'AKTIF'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {p.status}
                        </span>
                      </td>
                      {canManageAdmin && (
                        <td className="p-3 text-right">
                          <div className="inline-flex items-center justify-end gap-2">
                            <button
                              type="button"
                              disabled={savingEmp || togglingPegawaiId === p.pegawaiId}
                              onClick={() =>
                                setEmpForm({
                                  pegawaiId: p.pegawaiId,
                                  userId: p.userId,
                                  nama: p.nama,
                                  nipNik: p.nipNik,
                                  jabatan: p.jabatan,
                                  unit: p.unit,
                                  email: p.email,
                                  telepon: p.telepon,
                                  status: p.status
                                })
                              }
                              className="text-xs font-bold text-emerald-600 hover:underline disabled:opacity-50"
                            >
                              Edit
                            </button>
                            <button
                              type="button"
                              disabled={togglingPegawaiId === p.pegawaiId}
                              onClick={() => handleTogglePegawaiStatus(p)}
                              aria-label={`${p.status === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'} ${p.nama}`}
                              className={`px-2.5 py-1 rounded-lg text-[11px] font-bold transition disabled:opacity-50 ${
                                p.status === 'AKTIF'
                                  ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                                  : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              }`}
                            >
                              {togglingPegawaiId === p.pegawaiId
                                ? '...'
                                : p.status === 'AKTIF'
                                  ? 'Nonaktifkan'
                                  : 'Aktifkan'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>

          <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 overflow-x-auto ${cardClass}`}>
            <div>
              <h3 className="text-lg font-bold">Akun Pengguna & Delegasi Peran</h3>
              <p className={`text-xs ${muted}`}>
                Atur peran Kepala Sekolah, Wakil Kepala Sekolah, Admin TU, atau Guru/Pegawai. Setiap perubahan peran atau status akun wajib dikonfirmasi.
              </p>
            </div>

            {pendingUserAction && (
              <div
                role="alertdialog"
                aria-label="Konfirmasi perubahan akun pengguna"
                className={`p-4 rounded-2xl border flex flex-col sm:flex-row sm:items-center justify-between gap-3 ${
                  darkMode ? 'bg-amber-950/30 border-amber-700 text-amber-100' : 'bg-amber-50 border-amber-300 text-amber-950'
                }`}
              >
                <div className="text-xs space-y-0.5">
                  <p className="font-bold text-sm">
                    Konfirmasi {pendingUserAction.kind === 'ROLE' ? 'Perubahan Peran' : 'Perubahan Status Akun'}
                  </p>
                  <p>
                    {pendingUserAction.kind === 'ROLE' ? (
                      <>
                        Ubah peran <strong>{pendingUserAction.nama}</strong> dari{' '}
                        <strong>{formatRoleLabel(pendingUserAction.from)}</strong> menjadi{' '}
                        <strong>{formatRoleLabel(pendingUserAction.to)}</strong>?
                      </>
                    ) : (
                      <>
                        Ubah status akun <strong>{pendingUserAction.nama}</strong> dari{' '}
                        <strong>{pendingUserAction.from}</strong> menjadi{' '}
                        <strong>{pendingUserAction.to}</strong>?
                      </>
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-2 shrink-0">
                  <button
                    type="button"
                    disabled={applyingUserAction}
                    onClick={() => setPendingUserAction(null)}
                    className="px-3.5 py-2 rounded-xl text-xs font-bold bg-slate-200 text-slate-800 hover:bg-slate-300"
                  >
                    Batal
                  </button>
                  <button
                    type="button"
                    disabled={applyingUserAction}
                    onClick={handleConfirmUserAction}
                    className="px-4 py-2 rounded-xl text-xs font-bold bg-amber-600 hover:bg-amber-700 text-white disabled:opacity-50"
                  >
                    {applyingUserAction ? 'Menyimpan...' : 'Ya, Konfirmasi'}
                  </button>
                </div>
              </div>
            )}

            <table className="w-full text-left border-collapse text-sm">
              <thead>
                <tr className={`border-b text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                  <th className="p-3">Nama</th>
                  <th className="p-3">Unit</th>
                  <th className="p-3">Peran Saat Ini</th>
                  <th className="p-3">Status</th>
                  {canManageAdmin && <th className="p-3">Ubah Peran & Status</th>}
                </tr>
              </thead>
              <tbody>
                {users.map(u => {
                  const lockedRole = u.role === 'SUPERADMIN' && !isSuper;
                  const isSelf = u.uid === profile.uid;
                  return (
                    <tr
                      key={u.uid}
                      className={`border-b ${darkMode ? 'border-slate-800' : 'border-slate-100'} ${
                        u.status === 'NONAKTIF' ? 'opacity-65' : ''
                      }`}
                    >
                      <td className="p-3 font-semibold">
                        {u.nama}
                        {isSelf && <span className="ml-1.5 text-[10px] font-bold text-emerald-600">(Anda)</span>}
                      </td>
                      <td className="p-3 text-xs">{u.unit}</td>
                      <td className="p-3 text-xs font-bold">{formatRoleLabel(u.role)}</td>
                      <td className="p-3">
                        <span
                          className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                            u.status === 'AKTIF'
                              ? 'bg-emerald-100 text-emerald-800'
                              : 'bg-slate-200 text-slate-700'
                          }`}
                        >
                          {u.status}
                        </span>
                      </td>
                      {canManageAdmin && (
                        <td className="p-3">
                          <div className="flex flex-wrap items-center gap-2">
                            <select
                              aria-label={`Ubah peran ${u.nama}`}
                              value={u.role}
                              disabled={lockedRole || applyingUserAction}
                              onChange={e => {
                                const nextRole = e.target.value as UserRole;
                                if (nextRole === u.role) return;
                                setPendingUserAction({
                                  kind: 'ROLE',
                                  uid: u.uid,
                                  nama: u.nama,
                                  from: u.role,
                                  to: nextRole
                                });
                              }}
                              className={`px-2.5 py-1.5 rounded-lg border text-xs disabled:opacity-50 ${
                                darkMode ? 'bg-slate-800 border-slate-700 text-white' : 'bg-white border-slate-300'
                              }`}
                            >
                              <option value="PEGAWAI">Guru / Pegawai</option>
                              <option value="WAKIL_KEPALA_SEKOLAH">Wakil Kepala Sekolah</option>
                              <option value="KEPALA_SEKOLAH">Kepala Sekolah</option>
                              <option value="ADMIN">Admin TU</option>
                              {isSuper && <option value="SUPERADMIN">Super Admin</option>}
                            </select>
                            <button
                              type="button"
                              disabled={lockedRole || isSelf || applyingUserAction}
                              aria-label={`${u.status === 'AKTIF' ? 'Nonaktifkan akun' : 'Aktifkan akun'} ${u.nama}`}
                              onClick={() =>
                                setPendingUserAction({
                                  kind: 'STATUS',
                                  uid: u.uid,
                                  nama: u.nama,
                                  from: u.status,
                                  to: u.status === 'AKTIF' ? 'NONAKTIF' : 'AKTIF'
                                })
                              }
                              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-bold transition disabled:opacity-40 ${
                                u.status === 'AKTIF'
                                  ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                                  : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                              }`}
                            >
                              {u.status === 'AKTIF' ? 'Nonaktifkan' : 'Aktifkan'}
                            </button>
                          </div>
                        </td>
                      )}
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {canManageDelegation && (
            <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div>
                  <h3 className="text-lg font-bold flex items-center gap-2">
                    <ShieldCheck className="w-5 h-5 text-indigo-600" /> Delegasi Persetujuan Sementara (Plh. Kepala Sekolah)
                  </h3>
                  <p className={`text-xs ${muted}`}>
                    Tunjuk Wakil Kepala Sekolah, Admin, atau Guru senior sebagai Pelaksana Harian (Plh.) untuk menyetujui izin, koreksi absen, dan tinjauan lapangan selama Kepala Sekolah dinas luar/cuti.
                  </p>
                </div>
                {activeDelegation && (
                  <span className="px-2.5 py-1 rounded-lg bg-indigo-600 text-white text-[11px] font-extrabold">
                    Aktif Hari Ini
                  </span>
                )}
              </div>

              {approvalDelegation?.enabled && (
                <div
                  className={`p-3.5 rounded-2xl border text-xs flex flex-col sm:flex-row sm:items-center justify-between gap-2 ${
                    activeDelegation
                      ? darkMode
                        ? 'bg-indigo-950/40 border-indigo-700 text-indigo-100'
                        : 'bg-indigo-50 border-indigo-200 text-indigo-950'
                      : darkMode
                        ? 'bg-slate-800/60 border-slate-700 text-slate-200'
                        : 'bg-slate-50 border-slate-200 text-slate-800'
                  }`}
                >
                  <div className="space-y-0.5">
                    <p className="font-bold">
                      <UserCheck className="w-3.5 h-3.5 inline mr-1 text-indigo-600" />
                      {approvalDelegation.delegateNama} ({formatRoleLabel(approvalDelegation.delegateRole)}) •{' '}
                      {approvalDelegation.startDate} s.d. {approvalDelegation.endDate}
                    </p>
                    <p className="opacity-90">
                      Dasar: {approvalDelegation.reason} (oleh {approvalDelegation.delegatorNama})
                    </p>
                  </div>
                  <button
                    type="button"
                    disabled={savingDelegation}
                    onClick={() => void handleRevokeDelegation()}
                    className="px-3.5 py-2 rounded-xl bg-red-600 hover:bg-red-700 disabled:opacity-50 text-white font-bold whitespace-nowrap self-start sm:self-auto"
                  >
                    {savingDelegation ? 'Menyimpan...' : 'Nonaktifkan Delegasi'}
                  </button>
                </div>
              )}

              <form onSubmit={handleSaveDelegation} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                <div className="lg:col-span-2">
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Penerima Mandat Plh.</label>
                  <select
                    aria-label="Pilih pegawai penerima mandat Plh."
                    value={delegationForm.delegateUid}
                    onChange={e => setDelegationForm(prev => ({ ...prev, delegateUid: e.target.value }))}
                    className={inputClass}
                  >
                    <option value="">-- Pilih Akun Pegawai Aktif --</option>
                    {users
                      .filter(u => (u.status === 'AKTIF' && u.uid !== profile.uid) || u.uid === delegationForm.delegateUid)
                      .map(u => (
                        <option key={u.uid} value={u.uid}>
                          {u.nama} — {formatRoleLabel(u.role)} ({u.unit})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Tanggal Mulai</label>
                  <input
                    type="date"
                    aria-label="Tanggal mulai delegasi Plh."
                    value={delegationForm.startDate}
                    onChange={e => setDelegationForm(prev => ({ ...prev, startDate: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Tanggal Berakhir</label>
                  <input
                    type="date"
                    aria-label="Tanggal berakhir delegasi Plh."
                    value={delegationForm.endDate}
                    onChange={e => setDelegationForm(prev => ({ ...prev, endDate: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div className="sm:col-span-2 lg:col-span-4">
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Alasan / Nomor Surat Tugas</label>
                  <input
                    type="text"
                    placeholder="Contoh: Kepala Sekolah mengikuti Diklat Dinas Pendidikan Kota Tangerang"
                    value={delegationForm.reason}
                    maxLength={240}
                    onChange={e => setDelegationForm(prev => ({ ...prev, reason: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                {delegationFormError && (
                  <div
                    role="alert"
                    className={`sm:col-span-2 lg:col-span-4 p-3 rounded-xl border text-xs flex items-start gap-2 ${
                      darkMode ? 'bg-red-950/40 border-red-800 text-red-200' : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <span className="font-semibold">{delegationFormError}</span>
                  </div>
                )}
                <div className="sm:col-span-2 lg:col-span-4 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={savingDelegation}
                    className="px-5 py-2.5 bg-indigo-700 hover:bg-indigo-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <ShieldCheck className="w-4 h-4" />
                    {savingDelegation ? 'Menyimpan...' : 'Aktifkan / Perbarui Plh.'}
                  </button>
                </div>
              </form>
            </div>
          )}

          {canManageAdmin && (
            <div className={`rounded-2xl p-4 sm:p-6 border shadow-xs space-y-4 ${cardClass}`}>
              <div>
                <h3 className="text-lg font-bold flex items-center gap-2">
                  <CalendarClock className="w-5 h-5 text-emerald-600" /> Jadwal / Shift Khusus Per Pegawai
                </h3>
                <p className={`text-xs ${muted}`}>
                  Prioritas tertinggi di atas jadwal umum sekolah dan jadwal khusus tanggal (cocok untuk piket pagi, petugas kebersihan, satpam, atau shift khusus guru).
                </p>
              </div>

              <form onSubmit={handleSaveStaffShift} className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                <div>
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Pegawai</label>
                  <select
                    aria-label="Pilih pegawai untuk jadwal shift khusus"
                    value={shiftForm.pegawaiId}
                    onChange={e => setShiftForm(prev => ({ ...prev, pegawaiId: e.target.value }))}
                    className={inputClass}
                  >
                    <option value="">-- Pilih Pegawai --</option>
                    {pegawai
                      .filter(p => p.status === 'AKTIF' || p.pegawaiId === shiftForm.pegawaiId)
                      .map(p => (
                        <option key={p.pegawaiId} value={p.pegawaiId}>
                          {p.nama} ({p.unit})
                        </option>
                      ))}
                  </select>
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Label Shift / Tugas</label>
                  <input
                    type="text"
                    placeholder="Mis. Piket Gerbang Pagi"
                    maxLength={60}
                    value={shiftForm.label}
                    onChange={e => setShiftForm(prev => ({ ...prev, label: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Toleransi Telat (Menit)</label>
                  <input
                    type="number"
                    min={0}
                    max={120}
                    value={shiftForm.toleransiMenit}
                    onChange={e => setShiftForm(prev => ({ ...prev, toleransiMenit: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Berlaku Dari</label>
                  <input
                    type="date"
                    aria-label="Tanggal mulai shift khusus"
                    value={shiftForm.startDate}
                    onChange={e => setShiftForm(prev => ({ ...prev, startDate: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div>
                  <label className={`block text-xs font-bold mb-1 ${muted}`}>Berlaku Sampai</label>
                  <input
                    type="date"
                    aria-label="Tanggal selesai shift khusus"
                    value={shiftForm.endDate}
                    onChange={e => setShiftForm(prev => ({ ...prev, endDate: e.target.value }))}
                    className={inputClass}
                  />
                </div>
                <div className="grid grid-cols-2 gap-2">
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${muted}`}>Jam Masuk</label>
                    <input
                      type="time"
                      aria-label="Jam masuk shift khusus"
                      value={shiftForm.jamMasuk}
                      onChange={e => setShiftForm(prev => ({ ...prev, jamMasuk: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                  <div>
                    <label className={`block text-xs font-bold mb-1 ${muted}`}>Jam Pulang</label>
                    <input
                      type="time"
                      aria-label="Jam pulang shift khusus"
                      value={shiftForm.jamPulang}
                      onChange={e => setShiftForm(prev => ({ ...prev, jamPulang: e.target.value }))}
                      className={inputClass}
                    />
                  </div>
                </div>
                <div className="sm:col-span-2 lg:col-span-3 space-y-1.5">
                  <span className={`block text-xs font-bold ${muted}`}>Hari Berlaku</span>
                  <div className="flex flex-wrap gap-1.5">
                    {DAY_KEYS.map((dk: DayKey) => {
                      const activeDay = shiftForm.days.includes(dk);
                      return (
                        <button
                          key={dk}
                          type="button"
                          onClick={() =>
                            setShiftForm(prev => ({
                              ...prev,
                              days: activeDay
                                ? prev.days.filter(d => d !== dk)
                                : [...prev.days, dk]
                            }))
                          }
                          className={`px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                            activeDay
                              ? 'bg-emerald-700 text-white border-emerald-700'
                              : darkMode
                                ? 'bg-slate-800 border-slate-700 text-slate-300 hover:bg-slate-700'
                                : 'bg-slate-50 border-slate-200 text-slate-700 hover:bg-slate-100'
                          }`}
                        >
                          {DAY_LABELS[dk]}
                        </button>
                      );
                    })}
                  </div>
                </div>
                {shiftFormError && (
                  <div
                    role="alert"
                    className={`sm:col-span-2 lg:col-span-3 p-3 rounded-xl border text-xs flex items-start gap-2 ${
                      darkMode ? 'bg-red-950/40 border-red-800 text-red-200' : 'bg-red-50 border-red-300 text-red-800'
                    }`}
                  >
                    <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-red-600" />
                    <span className="font-semibold">{shiftFormError}</span>
                  </div>
                )}
                <div className="sm:col-span-2 lg:col-span-3 flex flex-wrap gap-2">
                  <button
                    type="submit"
                    disabled={savingShifts}
                    className="px-5 py-2.5 bg-emerald-700 hover:bg-emerald-800 disabled:opacity-60 text-white rounded-xl text-xs font-bold inline-flex items-center gap-1.5"
                  >
                    <Plus className="w-4 h-4" />
                    {savingShifts
                      ? 'Menyimpan...'
                      : shiftForm.id
                        ? 'Simpan Perubahan Shift'
                        : 'Tambah Shift Khusus'}
                  </button>
                  {shiftForm.id && (
                    <button
                      type="button"
                      disabled={savingShifts}
                      onClick={resetShiftForm}
                      className="px-4 py-2.5 bg-slate-200 text-slate-800 hover:bg-slate-300 disabled:opacity-50 rounded-xl text-xs font-bold"
                    >
                      Batal Edit
                    </button>
                  )}
                </div>
              </form>

              {staffShifts.length === 0 ? (
                <p className={`text-xs ${muted}`}>
                  Belum ada jadwal shift khusus per pegawai. Seluruh pegawai saat ini mengikuti jadwal sekolah reguler.
                </p>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left border-collapse text-xs sm:text-sm">
                    <thead>
                      <tr className={`border-b text-[11px] font-bold uppercase tracking-wider ${darkMode ? 'border-slate-800 text-slate-400' : 'border-slate-200 text-slate-600'}`}>
                        <th className="p-2.5">Pegawai &amp; Label</th>
                        <th className="p-2.5">Jam Kerja</th>
                        <th className="p-2.5">Periode &amp; Hari</th>
                        <th className="p-2.5">Status</th>
                        <th className="p-2.5 text-right">Aksi</th>
                      </tr>
                    </thead>
                    <tbody>
                      {staffShifts.map(item => (
                        <tr key={item.id} className={`border-b ${darkMode ? 'border-slate-800' : 'border-slate-100'}`}>
                          <td className="p-2.5">
                            <p className="font-bold">{item.nama}</p>
                            <p className={`text-xs ${muted}`}>{item.label}</p>
                          </td>
                          <td className="p-2.5 font-mono text-xs tabular-nums">
                            {item.jamMasuk}–{item.jamPulang} (tol. {item.toleransiMenit}m)
                          </td>
                          <td className="p-2.5 text-xs">
                            <p className="font-semibold tabular-nums">
                              {item.startDate} s.d. {item.endDate}
                            </p>
                            <p className={muted}>
                              {item.days.map(d => DAY_LABELS[d]).join(', ')}
                            </p>
                          </td>
                          <td className="p-2.5">
                            <span
                              className={`px-2 py-0.5 rounded-md text-[11px] font-bold ${
                                item.active
                                  ? 'bg-emerald-100 text-emerald-800'
                                  : 'bg-slate-200 text-slate-700'
                              }`}
                            >
                              {item.active ? 'Aktif' : 'Nonaktif'}
                            </span>
                          </td>
                          <td className="p-2.5 text-right">
                            <div className="inline-flex items-center gap-2">
                              <button
                                type="button"
                                disabled={savingShifts}
                                onClick={() => handleEditStaffShift(item)}
                                className="text-xs font-bold text-emerald-600 hover:underline disabled:opacity-50"
                              >
                                Edit
                              </button>
                              <button
                                type="button"
                                disabled={savingShifts}
                                onClick={() => void handleToggleStaffShiftActive(item)}
                                className={`px-2 py-1 rounded-lg text-[11px] font-bold disabled:opacity-50 ${
                                  item.active
                                    ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                                    : 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                }`}
                              >
                                {item.active ? 'Nonaktifkan' : 'Aktifkan'}
                              </button>
                              <button
                                type="button"
                                disabled={savingShifts}
                                onClick={() => void handleDeleteStaffShift(item)}
                                aria-label={`Hapus shift ${item.label} ${item.nama}`}
                                className="p-1.5 rounded-lg text-red-600 hover:bg-red-50 disabled:opacity-50"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}
        </div>
  );
}
