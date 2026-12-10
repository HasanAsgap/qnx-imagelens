# Benchmark — trim complex-image (ronde A18, Worker D)

Ukur yang bisa diukur, jujur. Semua angka di `numbers.json`; semua angka bisa
dilacak ke log mentah di direktori ini (`runs.jsonl`, `stock-*.log`,
`optimized-*.log`, `raw/*.gz`) atau ke snapshot A15 yang dikutip.

## Ringkasan

| Item | Hasil | Status |
|---|---|---|
| (a) IFS terkompresi gzip -9 | stock 15.031.110 B → optimized 11.211.778 B = **−3.819.332 B (−25,4%)** | terukur |
| (b) Byte transfer OTA | mentah **−10.361.768 B (−25,8%)**; terkompresi gzip -9 **−3.819.332 B (−25,4%)** per update IFS | terukur (ukuran file) |
| (c) RSS puncak workload (guest) | total private idle 58,96 → 58,74 MiB (−0,38%); loaded 72,12 → 71,75 MiB (−0,51%); proses workload.py identik 12.767.232 B | **tidak ada perubahan terukur** (n=1, noise) |
| (c2) Host QEMU VmHWM (proxy) | full-boot median 465.980 → 435.326 KiB (−30.654 KiB, −6,6%); rentang tidak tumpang tindih | terukur, tapi **proxy host-side, bukan RSS guest** |
| (d) Waktu boot | full-boot median stock 9.540 ms vs optimized 7.492 ms; rentang tumpang tindih penuh (6.547–17.188 vs 6.613–15.998 ms) | **NULL RESULT — tidak ada efek terukur** |

## Metode

- **IFS**: `complex.ifs` (40.089.740 B, sha256 `8dbbc65f…240`) vs
  `optimized-complex.ifs` (29.727.972 B, sha256 `2607b9ed…f7a8d`) dari
  `docs/evidence/complex-image/` — ukuran + sha256 diverifikasi ulang di tugas
  ini, cocok dengan headline A15. Tidak ada rebuild; file optimized sudah ada.
- **Kompresi**: `gzip -9 -k -c <ifs>`. mkifs TIDAK mengompresi IFS ini
  (`inspect-complex.txt`: flags `[INO_BITS, SORTED, TRAILER_V2]`, tanpa flag
  compress; imagefs disimpan mentah), jadi gzip -9 adalah proxy transfer
  yang wajar. File `.gz` disimpan di `raw/` dengan sha256 di `numbers.json`.
- **Boot latency**: QEMU 8.2.2 (Debian 1:8.2.2+ds-0ubuntu1.20) diinstal via apt
  di tugas ini (sebelumnya tidak ada QEMU di VM ini). Metode sama dengan
  Round 2 (`docs/evidence/boot-latency/run-boot-latency.sh`, FIX-A11 §4.2):
  wall-clock launch → baris pertama `Startup complete` di serial log, poll
  50 ms, 10 run per varian, interleaved stock/optimized, kill 2 detik sesudah
  marker, timeout 120 detik, flag `-m 512 -smp 2 --cpu max -display none
  -no-reboot`, hostfwd 2222→22 + 8080→8080, disk `disk-qemu.vmdk` yang sama.
  Skrip: `run-boot-latency-complex.sh`. 0 timeout dari 20 run.
- **RSS guest**: jumlah `privateMemBytes` semua proses dari snapshot
  imagelens-collector A15 (`snapshot-idle.json`/`snapshot-loaded.json` =
  stock; `snapshot-final-*.json` = optimized FINAL yang dikirim). n=1 per
  varian/state. procnto (pid 1) melaporkan `privateMemBytes=0` di semua
  snapshot, jadi memori kernel TIDAK termasuk di total.
- **RSS host**: `VmHWM` proses QEMU host dari `/proc/<pid>/status` pada
  saat marker — dibaca oleh skrip boot yang sama.

## Batasan jujur

1. **Boot: NULL.** Median full-boot selisih −2.048 ms pada n=6–7, tapi IQR
   ~4,5–5,7 detik dan rentang hampir identik. Selisih median lebih kecil
   dari noise. Jangan klaim speedup boot apa pun. Konsisten dengan Round 2
   (trim stock: median 17,57 dtk vs 22,32 dtk, juga null).
2. **Bimodal seperti Round 2.** Run 14–20 (stock-08..10, optimized-07..10)
   mencapai marker lewat jalur degraded (`No system file system, giving
   up`, mount `Invalid argument`, service dilewati) — waktu ~2,0–2,4 detik
   itu BUKAN boot penuh dan tidak sebanding. Hanya 13 run full-boot yang
   dipakai untuk perbandingan like-for-like (stock n=7, optimized n=6).
   Klasifikasi degraded diverifikasi terhadap isi log, bukan asumsi.
3. **RSS guest: tidak ada perubahan terukur.** Selisih <1% pada n=1, dan
   total idle opt-v1 (62.124.032 B) justru LEBIH TINGGI dari stock
   (61.825.024 B). Trim ini menghemat byte disk/flash, bukan memori
   residen — set proses yang jalan sama di kedua varian (21 idle / 22
   loaded).
4. **Host VmHWM bukan RSS guest.** Selisih −30.654 KiB median konsisten di
   kedua strata (full dan degraded), plausibel karena lebih sedikit halaman
   guest yang fault-in (IFS lebih kecil, lib lebih sedikit yang di-map saat
   boot) — tapi ini pengukuran sisi host, jangan dikutip sebagai "memori
   guest hemat 30 MB".
5. **Tidak terukur di tugas ini**: waktu tulis flash (tidak ada flash di
   setup QEMU), waktu dinding OTA (tergantung bandwidth link; hanya byte
   transfer yang dilaporkan), waktu dekompresi (IFS disimpan tanpa
   kompresi, tidak ada langkah dekompresi), re-run workload multi-sampel
   untuk RSS (butuh run baru; angka RSS di sini dari snapshot A15 n=1).
6. **Angka resmi A15 yang TIDAK diukur ulang di sini** (dikutip, bukan
   diklaim sebagai hasil tugas ini): 76 lib / 11.654.352 B / 8.933 simbol
   dihapus; workload 20/20 HTTP GET, iperf3 629 Mbits/s, 0 ldd:FATAL.

## File

- `numbers.json` — semua angka + satuan + n + metode
- `runs.jsonl` — 20 baris run boot (ms, status, rss_hwm_kb, log sha256)
- `stock-01..10.log`, `optimized-01..10.log` — serial log mentah tiap boot
- `batch-10x10.log` — transkrip konsol batch boot
- `run-boot-latency-complex.sh` — skrip boot (adaptasi Round 2)
- `raw/complex.ifs.gz`, `raw/optimized-complex.ifs.gz` — IFS terkompresi gzip -9
- `SHA256SUMS` — sha256 semua file evidence di direktori ini
