# The disk, laid out by disko during nixos-anywhere (DES-NIXOS §5). GPT with a BIOS boot partition and an ESP, so
# grub boots whichever way netcup's KVM starts the machine; one ext4 root. Check the disk's name in the netcup
# panel before the install: virtio disks are /dev/vda.
{
  disko.devices.disk.main = {
    type = "disk";
    device = "/dev/vda";
    content = {
      type = "gpt";
      partitions = {
        bios = {
          size = "1M";
          type = "EF02";
        };
        esp = {
          size = "512M";
          type = "EF00";
          content = {
            type = "filesystem";
            format = "vfat";
            mountpoint = "/boot";
            mountOptions = [ "umask=0077" ];
          };
        };
        root = {
          size = "100%";
          content = {
            type = "filesystem";
            format = "ext4";
            mountpoint = "/";
          };
        };
      };
    };
  };
}
