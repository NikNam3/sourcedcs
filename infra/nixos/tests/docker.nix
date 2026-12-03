# Docker, swap and the checkout (DES-NIXOS §4): deploy runs `docker compose`, owns /opt/sourcedcs, there is zram,
# and the weekly prune removes old images and build cache only, never volumes or the image of a
# running container. Run: nix build .#checks.x86_64-linux.sdcs-prod-docker
{ pkgs, modules }:
let
  image = pkgs.dockerTools.examples.bash;
in
pkgs.testers.runNixOSTest {
  name = "sdcs-prod-docker";
  nodes.machine = {
    imports = [ modules ];
    virtualisation.memorySize = 2048;
    virtualisation.diskSize = 4096;
  };
  testScript = ''
    machine.wait_for_unit("docker.service")

    with subtest("deploy runs docker compose"):
        machine.succeed("su deploy -c 'docker compose version'")
        machine.succeed("su deploy -c 'git --version'")

    with subtest("deploy owns the checkout and the backups directory"):
        assert machine.succeed("stat -c %U:%G /opt/sourcedcs").strip() == "deploy:users", "checkout owner"
        assert machine.succeed("stat -c %U:%G /opt/sourcedcs/backups").strip() == "deploy:users", "backups owner"

    # The swap file is checked on the host's configuration (checks.sdcs-prod-swapfile): a test VM always
    # replaces swapDevices with its own.
    with subtest("zram swap"):
        swaps = machine.succeed("swapon --show=NAME --noheadings")
        assert "zram" in swaps, swaps

    with subtest("the prune removes images and build cache only"):
        # The unit runs a generated script; read the script itself.
        unit = machine.succeed("cat $(systemctl show sourcedcs-docker-prune.service -p ExecStart --value | grep -o '/nix/store/[^ ;]*-start' | head -1)")
        assert "image prune" in unit, unit
        assert "builder prune" in unit, unit
        for bad in ["volume", "--volumes", "system prune", "container prune"]:
            assert bad not in unit, f"prune unit mentions {bad}"
        machine.succeed("systemctl list-timers sourcedcs-docker-prune.timer | grep -q sourcedcs-docker-prune")

    with subtest("the prune keeps the image of a running container"):
        machine.succeed("docker load < ${image}")
        machine.succeed("docker run -d -i --name keep ${image.imageName}:${image.imageTag} bash -c 'read -t 600'")
        machine.succeed("systemctl start sourcedcs-docker-prune.service")
        machine.succeed("docker image inspect ${image.imageName}:${image.imageTag}")
        machine.succeed("docker ps --filter name=keep --format '{{.Names}}' | grep -qx keep")

    with subtest("deploy builds an image with docker compose, as the deploy builds the wiki"):
        # deploy.yml runs `docker compose build mediawiki mediawiki-jobs` as deploy (the wiki is built on the
        # server). Offline here: the base is the image loaded above.
        machine.succeed("su deploy -c 'mkdir -p /tmp/wiki && cd /tmp/wiki && printf \"FROM ${image.imageName}:${image.imageTag}\\nRUN echo built > /built\\n\" > Dockerfile && printf \"services:\\n  wiki:\\n    build: .\\n    image: built-wiki\\n\" > compose.yml && docker compose build wiki'")
        assert machine.succeed("docker run --rm built-wiki bash -c 'read -r x < /built; echo $x'").strip() == "built"

    with subtest("container logs are capped"):
        logcfg = machine.succeed("docker inspect keep --format '{{json .HostConfig.LogConfig}}'").replace(" ", "")
        assert '"Type":"json-file"' in logcfg, logcfg
        assert '"max-size":"10m"' in logcfg, logcfg
        assert '"max-file":"3"' in logcfg, logcfg
  '';
}
