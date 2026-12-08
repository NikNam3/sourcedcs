# Docker for the Compose stack (DES-NIXOS §4). The deploy (deploy.yml) runs `git pull`, `docker compose pull` and
# `docker compose up -d` as deploy; nothing here starts the stack, `restart: unless-stopped` brings it back after
# a reboot. Changing this file restarts Docker and so every container: merge such a change when nobody is flying.
{ pkgs, ... }:
{
  virtualisation.docker = {
    enable = true;
    daemon.settings = {
      log-driver = "json-file";
      log-opts = {
        max-size = "10m";
        max-file = "3";
      };
    };
  };

  users.users.deploy.extraGroups = [ "docker" ];
  environment.systemPackages = [ pkgs.docker-compose ];

  # Old images and build cache pile up with every deploy (13 GB of them on the droplet). Never volumes, never
  # containers: docker keeps any image a container still uses.
  # A Docker that stops (or cannot start) is told (notify.nix).
  systemd.services.docker.onFailure = [ "sourcedcs-notify@%n.service" ];

  systemd.services.sourcedcs-docker-prune = {
    onFailure = [ "sourcedcs-notify@%n.service" ];
    description = "Remove images and build cache older than a week";
    after = [ "docker.service" ];
    requires = [ "docker.service" ];
    serviceConfig.Type = "oneshot";
    script = ''
      ${pkgs.docker}/bin/docker image prune --all --force --filter until=168h
      ${pkgs.docker}/bin/docker builder prune --force --filter until=168h
    '';
  };
  systemd.timers.sourcedcs-docker-prune = {
    wantedBy = [ "timers.target" ];
    timerConfig = {
      OnCalendar = "weekly";
      Persistent = true;
    };
  };
}
