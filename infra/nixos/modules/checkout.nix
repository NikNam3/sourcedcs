# The repo checkout the deploy works in (DES-NIXOS §4). Compose runs from /opt/sourcedcs/infra, so the project is
# `infra` and the volumes keep their names; /opt/sourcedcs/backups holds the SOT's nightly dumps (sot-backup's
# bind mount). Cloning the repo there is a step of the move, not of the system.
{ pkgs, ... }:
{
  systemd.tmpfiles.rules = [
    "d /opt/sourcedcs 0755 deploy users -"
    "d /opt/sourcedcs/backups 0755 deploy users -"
  ];
  environment.systemPackages = [ pkgs.git ];
}
