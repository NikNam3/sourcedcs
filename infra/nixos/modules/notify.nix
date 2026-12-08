# Being told (DES-NIXOS §12): `sourcedcs-notify "<text>"` posts one message to the admin channel's Discord webhook,
# and `sourcedcs-notify@<unit>.service` tells that <unit> failed, why and its failed run's log lines
# (notify/sourcedcs-unit-failed.sh). Units name it in
# their onFailure (backups.nix, docker.nix, health.nix).
#
# The webhook URL is a password: the human writes it to /var/lib/sourcedcs-notify/webhook (root only, one line).
# Without it nothing is sent and the journal keeps the text.
{ lib, pkgs, ... }:
let
  notify = pkgs.writeShellScriptBin "sourcedcs-notify" ''
    export PATH=${lib.makeBinPath (with pkgs; [ coreutils curl jq ])}:$PATH
    ${builtins.readFile ./notify/sourcedcs-notify.sh}
  '';
  unitFailed = pkgs.writeShellScriptBin "sourcedcs-unit-failed" ''
    export PATH=${lib.makeBinPath (with pkgs; [ coreutils gnugrep systemd notify ])}:$PATH
    ${builtins.readFile ./notify/sourcedcs-unit-failed.sh}
  '';
in
{
  options.sourcedcs.notify.package = lib.mkOption {
    type = lib.types.package;
    readOnly = true;
    default = notify;
    description = "The sourcedcs-notify command, for other modules' units.";
  };

  config = {
    environment.systemPackages = [ notify ];
    systemd.tmpfiles.rules = [ "d /var/lib/sourcedcs-notify 0700 root root -" ];

    systemd.services."sourcedcs-notify@" = {
      description = "Tell the admin channel that %i failed";
      scriptArgs = "%i";
      script = ''${unitFailed}/bin/sourcedcs-unit-failed "$1"'';
      serviceConfig.Type = "oneshot";
    };
  };
}
