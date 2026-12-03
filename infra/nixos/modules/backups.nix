# The nightly backup to the human's backup server (DES-NIXOS §7). At 04:00 UTC (after sot-backup's 03:00 dump) the
# service brings up the WireGuard tunnel, runs backup/sourcedcs-backup.sh, and takes the tunnel down again, so the
# server is a member of the human's network only while a backup runs.
#
# Nothing about the human's network is in this repo, which is public: the tunnel is the wg-quick file
# /var/lib/sourcedcs-backup/wg-backup.conf (private key, tunnel address, the server's key, endpoint and AllowedIPs)
# and the restic repository and password are /var/lib/sourcedcs-backup/env, both root-only and written by the human.
# A missing file fails the run with its path.
{ config, lib, pkgs, ... }:
let
  cfg = config.sourcedcs.backup;
  dir = "/var/lib/sourcedcs-backup";
in
{
  options.sourcedcs.backup.script = lib.mkOption {
    type = lib.types.path;
    default = ./backup/sourcedcs-backup.sh;
    description = "What one backup run does (the VM check swaps in a stub).";
  };

  config = {
    systemd.tmpfiles.rules = [ "d ${dir} 0700 root root -" ];

    networking.wg-quick.interfaces.wg-backup = {
      configFile = "${dir}/wg-backup.conf";
      autostart = false;
    };

    systemd.services.sourcedcs-backup = {
      description = "Nightly backup to the backup server";
      onFailure = [ "sourcedcs-notify@%n.service" ];
      after = [ "docker.service" ];
      path = with pkgs; [ bash coreutils findutils gnugrep gnutar docker restic ];
      # A system service has no $HOME, so restic gets its cache here.
      environment.RESTIC_CACHE_DIR = "/var/cache/sourcedcs-backup";
      serviceConfig = {
        Type = "oneshot";
        CacheDirectory = "sourcedcs-backup";
        # A hung dump or an unreachable backup server must not keep the tunnel up or block the next nights;
        # ExecStopPost still runs after the timeout.
        TimeoutStartSec = "2h";
        # The tunnel is started and stopped here rather than through Requires=: a unit that requires the tunnel is
        # stopped with it, which would cancel this run's own end. A tunnel that cannot start (no wg-backup.conf)
        # fails the run, and its journal names the file.
        ExecStartPre = "${pkgs.systemd}/bin/systemctl start wg-quick-wg-backup.service";
        ExecStart = "${pkgs.bash}/bin/bash ${cfg.script}";
        ExecStopPost = "${pkgs.systemd}/bin/systemctl stop wg-quick-wg-backup.service";
      };
    };

    systemd.timers.sourcedcs-backup = {
      wantedBy = [ "timers.target" ];
      timerConfig = {
        OnCalendar = "*-*-* 04:00:00 UTC";
        Persistent = true;
      };
    };
  };
}
