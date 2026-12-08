# Every host module (DES-NIXOS §4), one job per file. The host and the VM checks both import this list.
{
  imports = [
    ./base.nix
    ./firewall.nix
    ./docker.nix
    ./swap.nix
    ./checkout.nix
    ./backups.nix
    ./notify.nix
    ./health.nix
  ];
}
