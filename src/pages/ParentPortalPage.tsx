import { FormEvent, useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  Bookmark,
  BookmarkCheck,
  Calendar,
  CheckCircle2,
  Clock,
  FileText,
  HeartPulse,
  LogIn,
  Search,
  UserCheck,
  X,
  XCircle,
} from 'lucide-react';
import { StatusLabel } from '../components/StatusBadge';
import {
  DEFAULT_PENGATURAN,
  fetchPublicPengaturan,
  findPortalOrtuNisByClassAndName,
  getJakartaNow,
  subscribePortalOrtuByNis,
} from '../lib/firestoreService';
import { AbsensiStatus, Pengaturan, PortalOrtuHistoryItem, PortalOrtuSummary } from '../types';

interface ParentPortalPageProps {
  pengaturan?: Pengaturan | null;
  onOpenStaffLogin: () => void;
}

interface SavedChild {
  nis: string;
  nama_siswa: string;
  kelas: string;
}

type HistoryFilter = 'semua' | 'Hadir' | 'Terlambat' | 'izin_sakit' | 'Alpa';

const SAVED_CHILDREN_KEY = 'absensi_parent_saved_students_v1';

const CLASS_OPTIONS = ['X', 'X A', 'X B', 'XI', 'XI A', 'XI B', 'XII', 'XII A', 'XII B'];

function loadSavedChildren(): SavedChild[] {
  try {
    const raw = localStorage.getItem(SAVED_CHILDREN_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (item): item is SavedChild =>
          Boolean(
            item &&
              typeof item === 'object' &&
              typeof item.nis === 'string' &&
              typeof item.nama_siswa === 'string'
          )
      )
      .slice(0, 5);
  } catch {
    return [];
  }
}

function persistSavedChildren(items: SavedChild[]): void {
  try {
    localStorage.setItem(SAVED_CHILDREN_KEY, JSON.stringify(items.slice(0, 5)));
  } catch {
    // Ignore storage quota issues
  }
}

function formatIndoDate(yyyyMmDd: string): string {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(yyyyMmDd)) return yyyyMmDd;
  try {
    const dt = new Date(`${yyyyMmDd}T00:00:00Z`);
    return new Intl.DateTimeFormat('id-ID', {
      timeZone: 'UTC',
      weekday: 'short',
      day: 'numeric',
      month: 'short',
      year: 'numeric',
    }).format(dt);
  } catch {
    return yyyyMmDd;
  }
}

function getTodayStatusPresentation(
  entry: PortalOrtuHistoryItem | undefined,
  currentJam: string,
  settings: Pengaturan
) {
  if (!entry) {
    const jamMasukShort = (settings.jam_masuk || '07:00:00').slice(0, 5);
    const batasShort = (settings.batas_terlambat || '07:15:00').slice(0, 5);
    const pastBatas = currentJam > (settings.batas_terlambat || '07:15:00');
    return {
      toneClass: 'bg-slate-50 border-slate-200 text-slate-900',
      iconWrapClass: 'bg-slate-200/70 text-slate-700',
      Icon: Clock,
      headline: 'Belum Scan Masuk Hari Ini',
      subtext: pastBatas
        ? `Sudah melewati batas terlambat (${batasShort} WIB). Jika ananda masuk sekolah, data akan muncul otomatis saat kartu dipindai petugas.`
        : `Jam masuk sekolah pukul ${jamMasukShort} WIB. Status akan terbarui otomatis begitu kartu pelajar dipindai.`,
    };
  }

  switch (entry.status) {
    case 'Hadir':
      return {
        toneClass: 'bg-emerald-50 border-emerald-200 text-emerald-950',
        iconWrapClass: 'bg-emerald-100 text-emerald-700',
        Icon: CheckCircle2,
        headline: entry.jam_pulang ? 'Sudah Hadir & Sudah Pulang' : 'Sudah Hadir di Sekolah',
        subtext: entry.jam_pulang
          ? `Ananda datang tepat waktu pukul ${entry.jam_masuk.slice(0, 5)} WIB dan tercatat pulang pukul ${entry.jam_pulang.slice(0, 5)} WIB.`
          : `Ananda tercatat masuk tepat waktu pukul ${entry.jam_masuk.slice(0, 5)} WIB.`,
      };
    case 'Terlambat':
      return {
        toneClass: 'bg-amber-50 border-amber-200 text-amber-950',
        iconWrapClass: 'bg-amber-100 text-amber-700',
        Icon: AlertTriangle,
        headline: entry.jam_pulang ? 'Hadir Terlambat & Sudah Pulang' : 'Hadir di Sekolah (Terlambat)',
        subtext: entry.jam_pulang
          ? `Ananda tercatat masuk pukul ${entry.jam_masuk.slice(0, 5)} WIB dan pulang pukul ${entry.jam_pulang.slice(0, 5)} WIB.`
          : `Ananda tercatat masuk sekolah pukul ${entry.jam_masuk.slice(0, 5)} WIB (melewati batas ${(settings.batas_terlambat || '07:15:00').slice(0, 5)} WIB).`,
      };
    case 'Izin':
      return {
        toneClass: 'bg-blue-50 border-blue-200 text-blue-950',
        iconWrapClass: 'bg-blue-100 text-blue-700',
        Icon: FileText,
        headline: 'Tercatat Izin Hari Ini',
        subtext: entry.keterangan
          ? `Keterangan petugas: ${entry.keterangan}`
          : 'Petugas piket mencatat ananda izin pada hari ini.',
      };
    case 'Sakit':
      return {
        toneClass: 'bg-violet-50 border-violet-200 text-violet-950',
        iconWrapClass: 'bg-violet-100 text-violet-700',
        Icon: HeartPulse,
        headline: 'Tercatat Sakit Hari Ini',
        subtext: entry.keterangan
          ? `Keterangan petugas: ${entry.keterangan}`
          : 'Petugas piket mencatat ananda sakit pada hari ini.',
      };
    case 'Alpa':
    default:
      return {
        toneClass: 'bg-rose-50 border-rose-200 text-rose-950',
        iconWrapClass: 'bg-rose-100 text-rose-700',
        Icon: XCircle,
        headline: 'Tidak Hadir Tanpa Keterangan (Alpa)',
        subtext:
          entry.keterangan ||
          'Belum ada konfirmasi izin/sakit. Silakan hubungi wali kelas atau guru piket jika ada kekeliruan.',
      };
  }
}

export function ParentPortalPage({ pengaturan, onOpenStaffLogin }: ParentPortalPageProps) {
  const [publicSettings, setPublicSettings] = useState<Pengaturan>(
    pengaturan || DEFAULT_PENGATURAN
  );
  const [jakartaNow, setJakartaNow] = useState(() => getJakartaNow());

  const [kelasSelect, setKelasSelect] = useState('X');
  const [customKelas, setCustomKelas] = useState('');
  const [namaInput, setNamaInput] = useState('');

  const [activeNis, setActiveNis] = useState('');
  const [studentData, setStudentData] = useState<PortalOrtuSummary | null>(null);
  const [searching, setSearching] = useState(false);
  const [notFoundMessage, setNotFoundMessage] = useState('');
  const [lookupError, setLookupError] = useState('');

  const [historyFilter, setHistoryFilter] = useState<HistoryFilter>('semua');
  const [dateFilter, setDateFilter] = useState('');
  const [savedChildren, setSavedChildren] = useState<SavedChild[]>(() => loadSavedChildren());

  useEffect(() => {
    if (pengaturan) {
      setPublicSettings(pengaturan);
      return;
    }
    fetchPublicPengaturan()
      .then((res) => setPublicSettings(res))
      .catch(() => {});
  }, [pengaturan]);

  useEffect(() => {
    const timer = setInterval(() => {
      setJakartaNow(getJakartaNow());
    }, 30000);
    return () => clearInterval(timer);
  }, []);

  // Auto-select first saved child on initial load if available
  useEffect(() => {
    if (!activeNis && savedChildren.length > 0) {
      setActiveNis(savedChildren[0].nis);
    }
    // Only run once on mount
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Real-time subscription when an active student is selected
  useEffect(() => {
    if (!activeNis) {
      setStudentData(null);
      return;
    }

    setSearching(true);
    setLookupError('');
    const unsub = subscribePortalOrtuByNis(
      activeNis,
      (data) => {
        setSearching(false);
        if (!data) {
          setStudentData(null);
          setNotFoundMessage(
            'Data siswa belum ditemukan. Pastikan nama lengkap dan kelas sesuai data sekolah, atau minta Admin menyinkronkan data siswa.'
          );
          return;
        }
        setNotFoundMessage('');
        setStudentData(data);
        // Keep saved child metadata fresh if already saved
        setSavedChildren((prev) => {
          const exists = prev.some((c) => c.nis === data.nis);
          if (!exists) return prev;
          const updated = prev.map((c) =>
            c.nis === data.nis
              ? { nis: data.nis, nama_siswa: data.nama_siswa, kelas: data.kelas }
              : c
          );
          persistSavedChildren(updated);
          return updated;
        });
      },
      () => {
        setSearching(false);
        setLookupError('Gagal terhubung ke server absensi. Periksa koneksi internet Anda.');
      }
    );

    return () => unsub();
  }, [activeNis]);

  async function handleSearchByName(e: FormEvent) {
    e.preventDefault();
    const resolvedKelas = kelasSelect === '__custom__' ? customKelas.trim() : kelasSelect;
    const cleanNama = namaInput.trim();
    setLookupError('');
    setNotFoundMessage('');
    if (!resolvedKelas) {
      setLookupError('Pilih atau tulis kelas siswa.');
      return;
    }
    if (cleanNama.length < 3) {
      setLookupError('Masukkan nama lengkap siswa sesuai yang terdaftar di sekolah.');
      return;
    }

    setSearching(true);
    try {
      const foundNis = await findPortalOrtuNisByClassAndName(resolvedKelas, cleanNama);
      if (!foundNis) {
        setActiveNis('');
        setStudentData(null);
        setNotFoundMessage(
          `Tidak ditemukan siswa bernama "${cleanNama}" di kelas "${resolvedKelas}". Pastikan ejaan nama lengkap dan kelas sesuai data sekolah.`
        );
        return;
      }
      setHistoryFilter('semua');
      setDateFilter('');
      setActiveNis(foundNis);
    } catch {
      setLookupError('Gagal mencari data siswa. Periksa koneksi internet Anda.');
    } finally {
      setSearching(false);
    }
  }

  function handleSelectSavedChild(child: SavedChild) {
    setNotFoundMessage('');
    setLookupError('');
    setHistoryFilter('semua');
    setDateFilter('');
    setActiveNis(child.nis);
  }

  function handleRemoveSavedChild(nis: string) {
    const next = savedChildren.filter((c) => c.nis !== nis);
    setSavedChildren(next);
    persistSavedChildren(next);
  }

  function handleToggleSaveActiveStudent() {
    if (!studentData) return;
    const exists = savedChildren.some((c) => c.nis === studentData.nis);
    if (exists) {
      handleRemoveSavedChild(studentData.nis);
      return;
    }
    const next: SavedChild[] = [
      {
        nis: studentData.nis,
        nama_siswa: studentData.nama_siswa,
        kelas: studentData.kelas,
      },
      ...savedChildren.filter((c) => c.nis !== studentData.nis),
    ].slice(0, 5);
    setSavedChildren(next);
    persistSavedChildren(next);
  }

  const isCurrentSaved = Boolean(
    studentData && savedChildren.some((c) => c.nis === studentData.nis)
  );

  const todayEntry = useMemo(() => {
    if (!studentData) return undefined;
    return studentData.riwayat.find((r) => r.tanggal === jakartaNow.tanggal);
  }, [studentData, jakartaNow.tanggal]);

  const todayPresentation = useMemo(
    () => getTodayStatusPresentation(todayEntry, jakartaNow.jam, publicSettings),
    [todayEntry, jakartaNow.jam, publicSettings]
  );

  const historyStats = useMemo(() => {
    const counts = { hadir: 0, terlambat: 0, izinSakit: 0, alpa: 0 };
    if (!studentData) return counts;
    for (const item of studentData.riwayat) {
      if (item.status === 'Hadir') counts.hadir++;
      else if (item.status === 'Terlambat') counts.terlambat++;
      else if (item.status === 'Izin' || item.status === 'Sakit') counts.izinSakit++;
      else if (item.status === 'Alpa') counts.alpa++;
    }
    return counts;
  }, [studentData]);

  const filteredHistory = useMemo(() => {
    if (!studentData) return [];
    return studentData.riwayat.filter((item) => {
      if (dateFilter && item.tanggal !== dateFilter) return false;
      if (historyFilter === 'semua') return true;
      if (historyFilter === 'izin_sakit') {
        return item.status === 'Izin' || item.status === 'Sakit';
      }
      return item.status === (historyFilter as AbsensiStatus);
    });
  }, [studentData, historyFilter, dateFilter]);

  const schoolName = publicSettings.nama_sekolah || DEFAULT_PENGATURAN.nama_sekolah;
  const logoSrc = publicSettings.logo || DEFAULT_PENGATURAN.logo;
  const TodayIcon = todayPresentation.Icon;

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900 flex flex-col">
      {/* Compact 3-zone top bar */}
      <header className="sticky top-0 z-30 h-14 bg-white border-b border-slate-200 px-4 sm:px-6">
        <div className="max-w-5xl mx-auto h-full flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-9 h-9 rounded-lg border border-slate-200 bg-white p-1 shrink-0 flex items-center justify-center overflow-hidden">
              <img
                src={logoSrc}
                alt={schoolName}
                referrerPolicy="no-referrer"
                className="w-full h-full object-contain"
              />
            </div>
            <div className="min-w-0">
              <p className="font-display text-sm font-bold text-slate-900 truncate">
                {schoolName}
              </p>
              <p className="text-[11px] text-slate-500 truncate">
                Portal Pemantauan Orang Tua
              </p>
            </div>
          </div>

          <p className="hidden md:block text-xs font-medium text-slate-500 truncate">
            {jakartaNow.displayDate}
          </p>

          <button
            type="button"
            onClick={onOpenStaffLogin}
            className="min-h-[40px] px-3.5 rounded-lg border border-slate-300 bg-white hover:bg-slate-50 text-xs font-semibold text-slate-700 inline-flex items-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap"
          >
            <LogIn className="w-3.5 h-3.5 shrink-0" />
            <span>Login Staf</span>
          </button>
        </div>
      </header>

      <main className="flex-1 w-full max-w-5xl mx-auto px-4 sm:px-6 py-6 sm:py-8">
        <div className="mb-6">
          <h1 className="font-display text-xl sm:text-2xl font-bold text-slate-900 tracking-tight">
            Cek Kehadiran Siswa Hari Ini
          </h1>
          <p className="mt-1 text-sm text-slate-600">
            Pantau langsung status masuk, jam pulang, dan riwayat 14 hari terakhir tanpa perlu login.
          </p>
          <p className="mt-1.5 text-xs text-slate-500 md:hidden">
            {jakartaNow.displayDate} · Masuk {(publicSettings.jam_masuk || '07:00:00').slice(0, 5)} WIB
          </p>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-12 gap-6 items-start">
          {/* Left Column: Search & Quick Saved Children */}
          <div className="lg:col-span-5 space-y-5">
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-4">
              <div>
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Cari Berdasarkan Kelas &amp; Nama
                </h2>
                <p className="mt-0.5 text-xs text-slate-500">
                  Pilih kelas lalu ketik nama lengkap siswa sesuai data sekolah.
                </p>
              </div>

              <form onSubmit={handleSearchByName} className="space-y-3">
                <div>
                  <label
                    htmlFor="parent-kelas-select"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Kelas Siswa
                  </label>
                  <select
                    id="parent-kelas-select"
                    value={kelasSelect}
                    onChange={(e) => setKelasSelect(e.target.value)}
                    className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 bg-white text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  >
                    {CLASS_OPTIONS.map((k) => (
                      <option key={k} value={k}>
                        Kelas {k}
                      </option>
                    ))}
                    <option value="__custom__">Ketik kelas lainnya...</option>
                  </select>
                </div>

                {kelasSelect === '__custom__' && (
                  <div>
                    <label
                      htmlFor="parent-custom-kelas"
                      className="block text-xs font-semibold text-slate-700 mb-1.5"
                    >
                      Tulis Nama Kelas
                    </label>
                    <input
                      id="parent-custom-kelas"
                      type="text"
                      value={customKelas}
                      onChange={(e) => setCustomKelas(e.target.value)}
                      placeholder="Misal: X RPL 1"
                      className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                    />
                  </div>
                )}

                <div>
                  <label
                    htmlFor="parent-nama-input"
                    className="block text-xs font-semibold text-slate-700 mb-1.5"
                  >
                    Nama Lengkap Siswa
                  </label>
                  <input
                    id="parent-nama-input"
                    type="text"
                    value={namaInput}
                    onChange={(e) => setNamaInput(e.target.value)}
                    placeholder="Ketik nama lengkap siswa"
                    className="w-full min-h-[48px] px-3.5 rounded-xl border border-slate-300 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-blue-600/20 focus:border-blue-600"
                  />
                </div>

                <button
                  type="submit"
                  disabled={searching}
                  className="w-full min-h-[48px] px-4 rounded-xl bg-blue-700 hover:bg-blue-800 text-white text-sm font-semibold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-60"
                >
                  <Search className="w-4 h-4 shrink-0" />
                  <span>{searching ? 'Mencari Siswa...' : 'Cek Kehadiran Anak'}</span>
                </button>
              </form>

              {lookupError && (
                <div
                  role="alert"
                  className="p-3 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-800 leading-relaxed"
                >
                  {lookupError}
                </div>
              )}
            </section>

            {/* Saved Children Quick Access */}
            <section className="bg-white border border-slate-200 rounded-2xl p-5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <h2 className="font-display text-sm font-bold text-slate-900">
                  Anak Tersimpan di HP Ini
                </h2>
                <span className="text-xs font-mono tabular-nums text-slate-500">
                  {savedChildren.length}/5
                </span>
              </div>

              {savedChildren.length === 0 ? (
                <p className="text-xs text-slate-500 leading-relaxed">
                  Setelah mencari anak Anda, tekan tombol <strong>Simpan di HP</strong> agar besok pagi cukup 1 ketukan tanpa mengetik ulang nama.
                </p>
              ) : (
                <div className="divide-y divide-slate-100">
                  {savedChildren.map((child) => {
                    const isSelected = activeNis === child.nis;
                    return (
                      <div
                        key={child.nis}
                        className="py-2 first:pt-0 last:pb-0 flex items-center justify-between gap-2"
                      >
                        <button
                          type="button"
                          onClick={() => handleSelectSavedChild(child)}
                          className={`flex-1 min-h-[46px] px-3 py-2 rounded-xl text-left transition-colors cursor-pointer flex items-center justify-between gap-2 ${
                            isSelected
                              ? 'bg-blue-50 text-blue-900'
                              : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <div className="min-w-0">
                            <p className="text-sm font-semibold truncate">{child.nama_siswa}</p>
                            <p className="text-xs text-slate-500 truncate">
                              Kelas {child.kelas}
                            </p>
                          </div>
                          {isSelected && (
                            <UserCheck className="w-4 h-4 text-blue-700 shrink-0" />
                          )}
                        </button>
                        <button
                          type="button"
                          onClick={() => handleRemoveSavedChild(child.nis)}
                          aria-label={`Hapus ${child.nama_siswa} dari daftar tersimpan`}
                          className="min-h-[42px] min-w-[42px] rounded-xl text-slate-400 hover:text-rose-700 hover:bg-rose-50 inline-flex items-center justify-center cursor-pointer shrink-0"
                        >
                          <X className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          {/* Right Column: Real-Time Attendance Status & 14-Day History */}
          <div className="lg:col-span-7">
            {searching && !studentData && (
              <div className="bg-white border border-slate-200 rounded-2xl p-8 flex flex-col items-center justify-center text-center gap-3">
                <div className="w-6 h-6 rounded-full border-2 border-slate-200 border-t-blue-700 animate-spin" />
                <p className="text-sm font-medium text-slate-700">
                  Mengambil data kehadiran siswa...
                </p>
              </div>
            )}

            {!searching && notFoundMessage && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 space-y-3">
                <div className="flex items-start gap-3">
                  <div className="w-10 h-10 rounded-xl bg-amber-50 text-amber-700 flex items-center justify-center shrink-0">
                    <AlertTriangle className="w-5 h-5" />
                  </div>
                  <div className="space-y-1">
                    <h2 className="font-display text-base font-bold text-slate-900">
                      Data Siswa Belum Ditemukan
                    </h2>
                    <p className="text-sm text-slate-600 leading-relaxed">{notFoundMessage}</p>
                  </div>
                </div>
              </div>
            )}

            {!searching && !notFoundMessage && !studentData && (
              <div className="bg-white border border-slate-200 rounded-2xl p-6 sm:p-8 space-y-5">
                <div className="space-y-2">
                  <h2 className="font-display text-lg font-bold text-slate-900">
                    Cara Memantau Kehadiran Ananda
                  </h2>
                  <p className="text-sm text-slate-600 leading-relaxed">
                    Pilih <strong>Kelas</strong> dan ketik <strong>Nama Lengkap Siswa</strong> di formulir samping, lalu tekan tombol <strong>Cek Kehadiran Anak</strong> untuk melihat apakah ananda sudah masuk sekolah hari ini.
                  </p>
                </div>

                <div className="pt-4 border-t border-slate-100 grid grid-cols-1 sm:grid-cols-3 gap-4">
                  <div>
                    <p className="text-xs text-slate-500">Jam Masuk</p>
                    <p className="mt-0.5 text-base font-mono font-bold tabular-nums text-slate-900">
                      {(publicSettings.jam_masuk || '07:00:00').slice(0, 5)} WIB
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Batas Terlambat</p>
                    <p className="mt-0.5 text-base font-mono font-bold tabular-nums text-amber-700">
                      {(publicSettings.batas_terlambat || '07:15:00').slice(0, 5)} WIB
                    </p>
                  </div>
                  <div>
                    <p className="text-xs text-slate-500">Jam Pulang</p>
                    <p className="mt-0.5 text-base font-mono font-bold tabular-nums text-slate-900">
                      {(publicSettings.jam_pulang || '15:00:00').slice(0, 5)} WIB
                    </p>
                  </div>
                </div>

                <p className="text-xs text-slate-500 leading-relaxed">
                  Demi menjaga privasi siswa, halaman ini hanya menampilkan nama, kelas, dan catatan kehadiran tanpa menampilkan nomor telepon atau dokumen pribadi.
                </p>
              </div>
            )}

            {studentData && (
              <div className="space-y-5">
                {/* Student Identity + Today Status Highlight */}
                <section className="bg-white border border-slate-200 rounded-2xl p-5 sm:p-6 space-y-5">
                  <div className="flex flex-col sm:flex-row sm:items-start justify-between gap-3">
                    <div className="min-w-0">
                      <h2 className="font-display text-xl font-bold text-slate-900 leading-snug">
                        {studentData.nama_siswa}
                      </h2>
                      <p className="mt-1 text-xs sm:text-sm text-slate-600">
                        Kelas <span className="font-semibold text-slate-800">{studentData.kelas}</span> ·{' '}
                        {studentData.jurusan}
                      </p>
                    </div>

                    <button
                      type="button"
                      onClick={handleToggleSaveActiveStudent}
                      className={`min-h-[44px] px-3.5 rounded-xl border text-xs font-semibold inline-flex items-center justify-center gap-1.5 cursor-pointer shrink-0 whitespace-nowrap ${
                        isCurrentSaved
                          ? 'bg-blue-50 border-blue-200 text-blue-800 hover:bg-blue-100'
                          : 'bg-white border-slate-300 text-slate-700 hover:bg-slate-50'
                      }`}
                    >
                      {isCurrentSaved ? (
                        <>
                          <BookmarkCheck className="w-4 h-4 shrink-0" />
                          <span>Tersimpan di HP</span>
                        </>
                      ) : (
                        <>
                          <Bookmark className="w-4 h-4 shrink-0" />
                          <span>Simpan di HP</span>
                        </>
                      )}
                    </button>
                  </div>

                  {/* Today's Status Banner */}
                  <div className={`p-4 sm:p-5 rounded-xl border ${todayPresentation.toneClass}`}>
                    <div className="flex items-start gap-3.5">
                      <div
                        className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${todayPresentation.iconWrapClass}`}
                      >
                        <TodayIcon className="w-5 h-5" />
                      </div>
                      <div className="min-w-0 flex-1 space-y-1">
                        <p className="text-xs font-medium opacity-80">
                          Status Hari Ini · {formatIndoDate(jakartaNow.tanggal)}
                        </p>
                        <h3 className="font-display text-base sm:text-lg font-bold leading-snug">
                          {todayPresentation.headline}
                        </h3>
                        <p className="text-xs sm:text-sm opacity-90 leading-relaxed">
                          {todayPresentation.subtext}
                        </p>
                      </div>
                    </div>

                    {todayEntry && (
                      <div className="mt-4 pt-3.5 border-t border-black/10 grid grid-cols-2 gap-4">
                        <div>
                          <p className="text-[11px] font-medium opacity-75">Jam Masuk</p>
                          <p className="mt-0.5 text-base font-mono font-bold tabular-nums">
                            {todayEntry.jam_masuk ? `${todayEntry.jam_masuk.slice(0, 5)} WIB` : '—'}
                          </p>
                        </div>
                        <div>
                          <p className="text-[11px] font-medium opacity-75">Jam Pulang</p>
                          <p className="mt-0.5 text-base font-mono font-bold tabular-nums">
                            {todayEntry.jam_pulang ? `${todayEntry.jam_pulang.slice(0, 5)} WIB` : 'Belum pulang'}
                          </p>
                        </div>
                      </div>
                    )}
                  </div>

                  {/* 14-day Tabular Summary */}
                  <div className="grid grid-cols-4 divide-x divide-slate-200 pt-1">
                    <div className="pr-2 text-center sm:text-left">
                      <p className="text-[11px] text-slate-500">Hadir</p>
                      <p className="mt-0.5 text-lg font-display font-bold tabular-nums text-emerald-700">
                        {historyStats.hadir}
                      </p>
                    </div>
                    <div className="px-2 text-center sm:text-left">
                      <p className="text-[11px] text-slate-500">Terlambat</p>
                      <p className="mt-0.5 text-lg font-display font-bold tabular-nums text-amber-700">
                        {historyStats.terlambat}
                      </p>
                    </div>
                    <div className="px-2 text-center sm:text-left">
                      <p className="text-[11px] text-slate-500">Izin / Sakit</p>
                      <p className="mt-0.5 text-lg font-display font-bold tabular-nums text-blue-700">
                        {historyStats.izinSakit}
                      </p>
                    </div>
                    <div className="pl-2 text-center sm:text-left">
                      <p className="text-[11px] text-slate-500">Alpa</p>
                      <p className="mt-0.5 text-lg font-display font-bold tabular-nums text-rose-700">
                        {historyStats.alpa}
                      </p>
                    </div>
                  </div>
                </section>

                {/* 14-Day Attendance History */}
                <section className="bg-white border border-slate-200 rounded-2xl overflow-hidden">
                  <div className="px-5 py-4 border-b border-slate-200 space-y-3">
                    <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                      <div>
                        <h3 className="font-display text-sm font-bold text-slate-900">
                          Riwayat Kehadiran (14 Hari Terakhir)
                        </h3>
                        <p className="text-xs text-slate-500">
                          Pembaruan real-time langsung dari mesin absensi sekolah
                        </p>
                      </div>

                      <div className="flex items-center gap-2">
                        <div className="relative">
                          <Calendar className="w-3.5 h-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                          <input
                            type="date"
                            value={dateFilter}
                            onChange={(e) => setDateFilter(e.target.value)}
                            aria-label="Filter tanggal riwayat"
                            className="min-h-[38px] pl-8 pr-2.5 rounded-lg border border-slate-300 text-xs font-mono text-slate-700"
                          />
                        </div>
                        {dateFilter && (
                          <button
                            type="button"
                            onClick={() => setDateFilter('')}
                            className="min-h-[38px] px-2.5 rounded-lg border border-slate-200 text-xs font-medium text-slate-600 hover:bg-slate-50 cursor-pointer"
                          >
                            Reset
                          </button>
                        )}
                      </div>
                    </div>

                    <div className="flex flex-wrap gap-1.5">
                      {[
                        { id: 'semua' as const, label: 'Semua' },
                        { id: 'Hadir' as const, label: 'Hadir' },
                        { id: 'Terlambat' as const, label: 'Terlambat' },
                        { id: 'izin_sakit' as const, label: 'Izin / Sakit' },
                        { id: 'Alpa' as const, label: 'Alpa' },
                      ].map((tab) => (
                        <button
                          key={tab.id}
                          type="button"
                          onClick={() => setHistoryFilter(tab.id)}
                          className={`min-h-[36px] px-3 rounded-lg text-xs font-semibold transition-colors cursor-pointer ${
                            historyFilter === tab.id
                              ? 'bg-slate-900 text-white'
                              : 'bg-slate-100 text-slate-600 hover:bg-slate-200'
                          }`}
                        >
                          {tab.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  {filteredHistory.length === 0 ? (
                    <div className="p-8 text-center text-xs sm:text-sm text-slate-500">
                      {studentData.riwayat.length === 0
                        ? 'Belum ada riwayat absensi yang tercatat dalam 14 hari terakhir.'
                        : 'Tidak ada catatan kehadiran untuk filter yang dipilih.'}
                    </div>
                  ) : (
                    <div className="divide-y divide-slate-100">
                      {filteredHistory.map((item) => (
                        <div
                          key={item.tanggal}
                          className="px-5 py-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-2"
                        >
                          <div className="min-w-0 space-y-0.5">
                            <p className="text-sm font-semibold text-slate-900">
                              {formatIndoDate(item.tanggal)}
                            </p>
                            {item.keterangan && (
                              <p className="text-xs text-slate-500 leading-relaxed">
                                {item.keterangan}
                              </p>
                            )}
                          </div>

                          <div className="flex items-center justify-between sm:justify-end gap-4 shrink-0">
                            <div className="text-xs font-mono tabular-nums text-slate-600">
                              <span>
                                Masuk {item.jam_masuk ? item.jam_masuk.slice(0, 5) : '—'}
                              </span>
                              <span className="mx-1.5 text-slate-300">·</span>
                              <span>
                                Pulang {item.jam_pulang ? item.jam_pulang.slice(0, 5) : '—'}
                              </span>
                            </div>
                            <StatusLabel status={item.status} />
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </section>
              </div>
            )}
          </div>
        </div>
      </main>
    </div>
  );
}
