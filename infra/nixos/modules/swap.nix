# Swap (DES-NIXOS §4): zram as on the droplet, plus a 2 GB swap file behind it, so a memory spike slows the
# server instead of the kernel killing a container.
{
  zramSwap = {
    enable = true;
    memoryPercent = 50;
  };
  swapDevices = [
    {
      device = "/var/lib/swapfile";
      size = 2048;
    }
  ];
}
