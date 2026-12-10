#!/bin/sh
# A16 round 9 (FINAL): decisive PCI enumeration probe (pci-tool) +
# storage rw-mount probes (fsck first, ro then remount-rw).
echo "=== A16-TEST9-START ==="
echo "--- pci-server alive? ---"
ls /dev/pci
pidin | grep -E 'pci-server|io-sock|random'
echo "--- pci-tool: enumerate bus ---"
pci-tool
echo "PCI-TOOL-EXIT:$?"
echo "--- slog2info ---"
slog2info
echo "--- ifconfig ---"
ifconfig
ifconfig vtnet0 10.0.2.15 netmask 255.255.255.0 up
echo "IFCONFIG-PCI-EXIT:$?"
ping -c 2 10.0.2.2
echo "PING-PCI-EXIT:$?"
echo "--- storage: fsck first, then rw mount ---"
devb-ram ram capacity=32768 &
sleep 2
DISK=""
for d in /dev/hd0 /dev/ram0; do
  if [ -e $d ]; then DISK=$d; fi
done
echo "DISK-NODE:$DISK"
mkqnx6fs -q $DISK
echo "MKQNX6FS-EXIT:$?"
chkqnx6fs $DISK
echo "CHKQNX6FS-PRE-EXIT:$?"
mount -t qnx6 $DISK /dev/shmem/mnt
echo "MOUNT-RW-EXIT:$?"
mount -t qnx6 -o ro $DISK /dev/shmem/mnt
echo "MOUNT-RO-EXIT:$?"
mount -u -o rw /dev/shmem/mnt
echo "REMOUNT-RW-EXIT:$?"
echo "imagelens-a16-storage-test" > /dev/shmem/mnt/hello.txt
echo "WRITE-EXIT:$?"
ls -l /dev/shmem/mnt
cat /dev/shmem/mnt/hello.txt
df /dev/shmem/mnt
echo "=== A16-TEST9-END ==="
