# Every 5 minutes: containers, disk and certificates, told to Discord only when something changed (DES-NIXOS §12;
# the rules are in health/sourcedcs-health.sh). State is /var/lib/sourcedcs-health/state.
{ config, pkgs, ... }:
{
  systemd.services.sourcedcs-health = {
    description = "Check containers, disk and certificates";
    after = [ "docker.service" ];
    onFailure = [ "sourcedcs-notify@%n.service" ];
    path = [ config.sourcedcs.notify.package ] ++ (with pkgs; [ bash coreutils gawk docker openssl ]);
    serviceConfig = {
      Type = "oneshot";
      StateDirectory = "sourcedcs-health";
      ExecStart = "${pkgs.bash}/bin/bash ${./health/sourcedcs-health.sh}";
    };
  };

  systemd.timers.sourcedcs-health = {
    wantedBy = [ "timers.target" ];
    timerConfig = {
      OnCalendar = "*:0/5";
      AccuracySec = "30s";
    };
  };
}
