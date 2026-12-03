# Users, SSH and Nix itself (DES-NIXOS §4).
# - `deploy` is the only login: SSH keys only, passwordless sudo (nixos-rebuild --use-remote-sudo needs it).
#   Its keys are every infra/nixos/keys/*.pub; adding a key is adding a file.
# - root never logs in over SSH. Users stay mutable so the human can give root a password with `passwd` for the
#   netcup console, kept on the server and never in the repo.
{ config, lib, pkgs, ... }:
let
  keyDir = ../keys;
  keyFiles = lib.filter (n: lib.hasSuffix ".pub" n) (lib.attrNames (builtins.readDir keyDir));
in
{
  options.sourcedcs.authorizedKeys = lib.mkOption {
    type = lib.types.listOf lib.types.str;
    default = map (n: lib.fileContents (keyDir + "/${n}")) keyFiles;
    description = "SSH public keys that may log in as deploy (default: infra/nixos/keys/*.pub).";
  };

  config = {
    time.timeZone = "UTC";

    users.users.deploy = {
      isNormalUser = true;
      extraGroups = [ "wheel" ];
      openssh.authorizedKeys.keys = config.sourcedcs.authorizedKeys;
    };
    security.sudo.wheelNeedsPassword = false;

    services.openssh = {
      enable = true;
      settings = {
        PasswordAuthentication = false;
        KbdInteractiveAuthentication = false;
        PermitRootLogin = "no";
      };
    };

    nix.settings = {
      experimental-features = [ "nix-command" "flakes" ];
      trusted-users = [ "root" "deploy" ];
    };
    nix.gc = {
      automatic = true;
      dates = "weekly";
      options = "--delete-older-than 30d";
    };

    services.journald.settings.Journal.SystemMaxUse = "500M";

    environment.systemPackages = with pkgs; [ vim htop ];
  };
}
