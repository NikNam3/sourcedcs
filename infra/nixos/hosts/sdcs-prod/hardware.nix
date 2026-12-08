# A KVM guest with virtio devices. Grub is installed for BIOS (disko adds the EF02 disk to grub's devices) and for
# EFI as the removable path, so either firmware finds it.
{ modulesPath, ... }:
{
  imports = [ (modulesPath + "/profiles/qemu-guest.nix") ];

  boot.loader.grub = {
    enable = true;
    efiSupport = true;
    efiInstallAsRemovable = true;
    # /boot is 512 MB: at most 10 generations of kernels, so a switch never fails on a full ESP.
    configurationLimit = 10;
  };
}
