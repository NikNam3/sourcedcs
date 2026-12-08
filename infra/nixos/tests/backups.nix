# The nightly backup's plumbing (DES-NIXOS §7): the WireGuard tunnel exists only while a backup runs, a backup lands
# in an append-only restic REST server behind it, and that server refuses to delete. `prod` gets a stub backup
# script (the real one is tested against stubs in infra/tests/backup-script.test.js); the tunnel file and restic env
# file are written by the test, as the human writes them on the server. Test keys only (nixpkgs' snakeoil keys).
# Run: nix build .#checks.x86_64-linux.sdcs-prod-backups
{ pkgs, modules }:
let
  keys = import (pkgs.path + "/nixos/tests/wireguard/snakeoil-keys.nix");
  stub = pkgs.writeShellScript "stub-backup" ''
    set -euo pipefail
    set -a; . /var/lib/sourcedcs-backup/env; set +a
    if [ -e /run/stub-hang ]; then sleep 600; fi
    restic backup --host sdcs-prod --tag nightly /etc/hostname
  '';
  wgConf = pkgs.writeText "wg-backup.conf" ''
    [Interface]
    PrivateKey = ${keys.peer1.privateKey}
    Address = 10.99.0.2/32

    [Peer]
    PublicKey = ${keys.peer0.publicKey}
    Endpoint = backup:51820
    AllowedIPs = 10.99.0.1/32
  '';
  resticEnv = pkgs.writeText "env" ''
    RESTIC_REPOSITORY=rest:http://10.99.0.1:8000/sdcs-prod
    RESTIC_PASSWORD=test-only
  '';
in
pkgs.testers.runNixOSTest {
  name = "sdcs-prod-backups";
  nodes.prod = {
    imports = [ modules ];
    sourcedcs.backup.script = stub;
    # The host's limit is 2 h (checked on the host config, checks.sdcs-prod-limits); a VM cannot wait that long.
    systemd.services.sourcedcs-backup.serviceConfig.TimeoutStartSec = pkgs.lib.mkForce "10s";
    environment.systemPackages = [ pkgs.restic ];
  };
  nodes.backup = {
    networking.wireguard.interfaces.wg0 = {
      ips = [ "10.99.0.1/24" ];
      listenPort = 51820;
      privateKey = keys.peer0.privateKey;
      peers = [
        {
          publicKey = pkgs.lib.removeSuffix "\n" keys.peer1.publicKey;
          allowedIPs = [ "10.99.0.2/32" ];
        }
      ];
    };
    networking.firewall.allowedUDPPorts = [ 51820 ];
    networking.firewall.interfaces.wg0.allowedTCPPorts = [ 8000 ];
    services.restic.server = {
      enable = true;
      listenAddress = "8000";
      appendOnly = true;
      extraFlags = [ "--no-auth" ];
    };
  };
  testScript = ''
    start_all()
    backup.wait_for_unit("wireguard-wg0.service")
    backup.wait_for_unit("restic-rest-server.socket")
    prod.wait_for_unit("multi-user.target")

    with subtest("no tunnel at boot"):
        prod.fail("ip link show wg-backup")

    with subtest("a missing tunnel file stops the backup and names the file"):
        prod.fail("systemctl start sourcedcs-backup.service")
        prod.succeed("journalctl -u wg-quick-wg-backup.service | grep -q /var/lib/sourcedcs-backup/wg-backup.conf")
        prod.fail("ip link show wg-backup")

    prod.succeed("install -m 600 ${wgConf} /var/lib/sourcedcs-backup/wg-backup.conf")
    prod.succeed("install -m 600 ${resticEnv} /var/lib/sourcedcs-backup/env")
    renv = "set -a; . /var/lib/sourcedcs-backup/env; set +a;"

    with subtest("the repository is made once, by hand, through the tunnel"):
        prod.succeed("systemctl start wg-quick-wg-backup.service")
        prod.succeed(f"{renv} restic init")
        prod.succeed("systemctl stop wg-quick-wg-backup.service")

    with subtest("a backup goes through the tunnel and takes it down again"):
        prod.succeed("systemctl start sourcedcs-backup.service")
        backup.succeed("test $(ls /var/lib/restic/sdcs-prod/snapshots | wc -l) -eq 1")
        prod.wait_until_fails("ip link show wg-backup", timeout=30)

    with subtest("a hung backup is stopped and still takes the tunnel down"):
        prod.succeed("touch /run/stub-hang")
        prod.fail("systemctl start sourcedcs-backup.service")
        prod.succeed("systemctl show -p Result sourcedcs-backup.service | grep -q Result=timeout")
        prod.wait_until_fails("ip link show wg-backup", timeout=30)
        prod.succeed("rm /run/stub-hang")

    with subtest("the backup server refuses to delete"):
        prod.succeed("systemctl start wg-quick-wg-backup.service")
        prod.succeed(f"{renv} restic snapshots --host sdcs-prod | grep nightly")
        prod.fail(f"{renv} restic forget --keep-last 0 --host sdcs-prod --unsafe-allow-remove-all")
        backup.succeed("test $(ls /var/lib/restic/sdcs-prod/snapshots | wc -l) -eq 1")
        prod.succeed("systemctl stop wg-quick-wg-backup.service")

    with subtest("the timer runs nightly"):
        prod.succeed("systemctl list-timers sourcedcs-backup.timer | grep -q sourcedcs-backup")
  '';
}
