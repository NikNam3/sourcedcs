# The production server: netcup VPS Lite 1 G12.5s (DES-NIXOS §5, Q6).
{
  imports = [
    ./disk.nix
    ./hardware.nix
    ./network.nix
    ../../modules
  ];

  networking.hostName = "sdcs-prod";

  # The release the server was installed with. Never changed after the install, also not when nixpkgs-server
  # moves to a newer release.
  system.stateVersion = "26.11";
}
