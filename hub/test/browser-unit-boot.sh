# Becomes systemd on a copy of this system. Called by browser-unit.test.sh in namespaces of its own.
ip link set lo up 2>/dev/null || "$NODE" -e "process.exitCode = 0" # Without ip, systemd raises lo itself.
mount --make-rprivate /
S=$LAB/sys
mount -t tmpfs -o size=700m,mode=755 tmpfs "$S"
mkdir "$S/up" "$S/work" "$S/root"
mount -t overlay overlay -o "lowerdir=/,upperdir=$S/up,workdir=$S/work" "$S/root"
R=$S/root
mount -t proc proc "$R/proc"
mount --bind "$R/proc/sys" "$R/proc/sys"; mount -o remount,ro,bind "$R/proc/sys"
mount -t sysfs -o ro sysfs "$R/sys"
mount -t tmpfs tmpfs "$R/run"; mount -t tmpfs tmpfs "$R/tmp"
mount -t cgroup2 cgroup2 "$R/sys/fs/cgroup"
mount -t tmpfs -o mode=755 tmpfs "$R/dev"; mkdir "$R/dev/pts" "$R/dev/shm"
mount -t devpts -o newinstance,ptmxmode=0666,mode=0620 devpts "$R/dev/pts"; mount -t tmpfs tmpfs "$R/dev/shm"
for n in null zero full random urandom tty; do touch "$R/dev/$n"; mount --bind "/dev/$n" "$R/dev/$n"; done
ln -s pts/ptmx "$R/dev/ptmx"; ln -s /proc/self/fd "$R/dev/fd"
ln -s /proc/self/fd/0 "$R/dev/stdin"; ln -s /proc/self/fd/1 "$R/dev/stdout"; ln -s /proc/self/fd/2 "$R/dev/stderr"
mkdir -p "$R/lab/out" "$R/lab/repo" "$R/lab/program"
mount --bind "$LAB/out" "$R/lab/out"; mount --bind "$HERE" "$R/lab/repo"; mount --bind "$PROGRAM" "$R/lab/program"
hostname atlas
rm -f "$R/etc/machine-id"; echo 0123456789abcdef0123456789abcdef > "$R/etc/machine-id"
# Only what this trial needs. What touches the machine around it stays away.
U=$R/etc/systemd/system; mkdir -p "$U"
for u in systemd-sysctl systemd-modules-load systemd-tmpfiles-setup-dev systemd-tmpfiles-setup-dev-early systemd-remount-fs systemd-udevd systemd-udev-trigger systemd-binfmt systemd-random-seed systemd-pstore systemd-hwdb-update systemd-timesyncd systemd-resolved systemd-networkd console-getty getty@ serial-getty@; do ln -sf /dev/null "$U/$u.service"; done
for u in dev-hugepages.mount dev-mqueue.mount sys-kernel-config.mount sys-kernel-debug.mount sys-kernel-tracing.mount sys-fs-fuse-connections.mount proc-sys-fs-binfmt_misc.automount getty.target systemd-udevd-kernel.socket systemd-udevd-control.socket; do ln -sf /dev/null "$U/$u"; done
printf '[Unit]\nDescription=Lab\nRequires=dbus.socket systemd-journald.service\nWants=lab.service\nAllowIsolate=yes\n' > "$U/lab.target"
printf '[Unit]\nDescription=The trial\n[Service]\nType=oneshot\nRemainAfterExit=yes\nTimeoutStartSec=140\nExecStart=/bin/sh /lab/repo/hub/test/browser-unit-trial.sh %s\nStandardOutput=append:/lab/out/trial.txt\nStandardError=append:/lab/out/trial.txt\n' "$NODE" > "$U/lab.service"
for d in multi-user sockets timers network-online sysinit; do rm -rf "$U/$d.target.wants"; done
cd "$R"; mkdir -p old; pivot_root . old; umount -l /old
exec env -i container=lab PATH=/usr/sbin:/usr/bin:/sbin:/bin LANG=C.UTF-8 "$SYSTEMD" --unit=lab.target --log-target=journal --show-status=0
