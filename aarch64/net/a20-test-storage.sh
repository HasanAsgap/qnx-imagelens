#!/bin/sh
# A20-STORAGE (11 Des 2026, WORKER 1 QNX RONDE A20) — storage RW end-to-end
# in-repo: mount qnx6 RW on the devb-ram disk via sync=optional, write,
# umount, remount, read back. Runs AFTER a16-test9.sh (which leaves
# devb-ram running, /dev/hd0 formatted qnx6, /dev/shmem/mnt mounted RO
# after its default RW mount + remount-RW both fail EROFS).
#
# ROOT CAUSE (temuan A19 Worker 2, dibuktikan ulang di sini):
# fs-qnx6 default sync=mandatory menuntut drive mendukung sinkronisasi;
# devb-ram (RAM disk) tidak mendukung sync -> mount RW gagal EROFS
# ("Can't mount ... Read-only file system", exit 1), mount RO tetap 0.
# sync=optional = coba sync, abaikan bila drive tidak mendukung, jadi
# mount RW berhasil di devb-ram. Ini BUKAN perbaikan devb-ram, melainkan
# flag mount yang benar untuk media tanpa dukungan sync.
# PCI tetap mati (pci-server tanpa modul HW aarch64 di SDP 8.0) — ronde
# tersendiri, BUKAN bagian tes ini; jangan baca baris PCI sebagai gagal
# storage.
echo "=== A20-STORAGE-START ==="
echo "--- disk node (reuse devb-ram dari a16-test9 bila sudah jalan) ---"
DISK=""
for d in /dev/hd0 /dev/ram0; do
  if [ -e $d ]; then DISK=$d; fi
done
if [ -z "$DISK" ]; then
  devb-ram ram capacity=32768 &
  sleep 2
  for d in /dev/hd0 /dev/ram0; do
    if [ -e $d ]; then DISK=$d; fi
  done
fi
echo "DISK-NODE:$DISK"
echo "--- lepas mount RO sisa a16-test9 ---"
umount /dev/shmem/mnt
echo "UMOUNT-PRE-EXIT:$?"
echo "--- kontrol: mount default (sync=mandatory, harap EROFS exit 1) ---"
mount -t qnx6 $DISK /dev/shmem/mnt
echo "MOUNT-RW-DEFAULT-EXIT:$?"
echo "--- format ulang lalu mount sync=optional ---"
mkqnx6fs -q $DISK
echo "MKQNX6FS-A20-EXIT:$?"
mount -t qnx6 -o sync=optional $DISK /dev/shmem/mnt
echo "MOUNT-RW-SYNCOPT-EXIT:$?"
echo "imagelens-a20-syncopt" > /dev/shmem/mnt/hello-a20.txt
echo "WRITE-SYNCOPT-EXIT:$?"
ls -l /dev/shmem/mnt
cat /dev/shmem/mnt/hello-a20.txt
df /dev/shmem/mnt
umount /dev/shmem/mnt
echo "UMOUNT-SYNCOPT-EXIT:$?"
echo "--- remount sync=optional, baca kembali (uji persistensi) ---"
mount -t qnx6 -o sync=optional $DISK /dev/shmem/mnt
echo "MOUNT-RW-REMOUNT-EXIT:$?"
cat /dev/shmem/mnt/hello-a20.txt
echo "READBACK-EXIT:$?"
ls -l /dev/shmem/mnt
df /dev/shmem/mnt
echo "--- dibiarkan termount: workload storage HIDUP saat collector snapshot ---"
echo "=== A20-STORAGE-END ==="
