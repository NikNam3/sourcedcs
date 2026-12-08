# The production server as a NixOS configuration (docs/wip/DES-NIXOS.md). flake.nix merges this into its outputs:
# the host, and one VM check per file in tests/ (checks.x86_64-linux.sdcs-prod-<name>). The checks import the
# modules but not hosts/: a VM has no netcup disk and no netcup network.
{ nixpkgs-server, disko }:
let
  system = "x86_64-linux";
  pkgs = nixpkgs-server.legacyPackages.${system};
  modules = ./modules;
  test = name: import (./tests + "/${name}.nix") { inherit pkgs modules; };
in
rec {
  nixosConfigurations.sdcs-prod = nixpkgs-server.lib.nixosSystem {
    inherit system;
    modules = [ disko.nixosModules.disko ./hosts/sdcs-prod ];
  };

  checks.${system} = {
    sdcs-prod-base = test "base";
    sdcs-prod-docker = test "docker";
    sdcs-prod-backups = test "backups";
    sdcs-prod-notify = test "notify";
    # The host itself, for what a VM cannot show (a test VM replaces swapDevices with its own).
    sdcs-prod-swapfile =
      let
        swaps = map (s: "${s.device}:${toString s.size}") nixosConfigurations.sdcs-prod.config.swapDevices;
      in
      assert pkgs.lib.assertMsg (builtins.elem "/var/lib/swapfile:2048" swaps)
        "the host has no 2 GB /var/lib/swapfile (swapDevices: ${toString swaps})";
      pkgs.runCommand "sdcs-prod-swapfile" { } "touch $out";
    # Limits a VM check overrides or cannot reach: a hung backup is stopped after 2 h (the tunnel then comes down),
    # and /boot (512 MB) keeps at most 10 generations so a switch never fails on a full ESP.
    sdcs-prod-limits =
      let
        cfg = nixosConfigurations.sdcs-prod.config;
        timeout = cfg.systemd.services.sourcedcs-backup.serviceConfig.TimeoutStartSec or null;
        limit = cfg.boot.loader.grub.configurationLimit;
      in
      assert pkgs.lib.assertMsg (timeout == "2h") "sourcedcs-backup TimeoutStartSec is ${toString timeout}, not 2h";
      assert pkgs.lib.assertMsg (limit == 10) "grub configurationLimit is ${toString limit}, not 10";
      pkgs.runCommand "sdcs-prod-limits" { } "touch $out";
  };
}
