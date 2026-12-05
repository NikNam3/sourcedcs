{
  description = "SOURCE DCS — ATO brief, GCI server, and .miz→YAML tooling";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
    flake-utils.url = "github:numtide/flake-utils";
    # The production server (infra/nixos, docs/wip/DES-NIXOS.md) runs the stable branch; the dev shells stay on
    # unstable. Moving the server to the next release is this line, then `nix flake update nixpkgs-server`.
    nixpkgs-server.url = "github:NixOS/nixpkgs/nixos-26.11";
    disko = {
      url = "github:nix-community/disko";
      inputs.nixpkgs.follows = "nixpkgs-server";
    };
  };

  outputs = { self, nixpkgs, flake-utils, nixpkgs-server, disko }:
    nixpkgs.lib.recursiveUpdate (flake-utils.lib.eachDefaultSystem (system:
      let
        pkgs = nixpkgs.legacyPackages.${system};

        # Node.js versions matching each service's Dockerfile
        nodejs22 = pkgs.nodejs_22;

        # Python environment for repo tooling (miztoyaml, perf's chart extraction, their tests)
        pythonEnv = pkgs.python3.withPackages (ps: [
          ps.pyyaml
          ps.pymupdf
          ps.pillow
          ps.pytest
          ps.numpy
          ps.pandas
          ps.matplotlib
        ]);

      in {
        devShells.default = pkgs.mkShell {
          name = "sourcedcs";
          buildInputs = [
            nodejs22
            pythonEnv
            pkgs.docker
            pkgs.docker-compose
            pkgs.wine64 # crc-desktop's `npm run pack:win` (electron-builder) on Linux
          ];
          shellHook = ''
            # electron-builder looks for wine64
            mkdir -p $HOME/.local/bin
            ln -sf $(which wine) $HOME/.local/bin/wine64
            export PATH="$HOME/.local/bin:$PATH"

            echo "SOURCE DCS dev shell"
            echo "  node    $(node --version)"
            echo "  python  $(python3 --version)"
            echo ""
            echo "Individual services:"
            echo "  miztoyaml:     python3 -m tools.miztoyaml <file.miz>"
            echo "  atobrief:      cd atobrief && PORT=4000 npm start"
            echo "  sourcedcs-web: cd sourcedcs-web && PORT=7000 npm start"
            echo "  tests:         python3 -m pytest tools/tests/ -v"
            echo ""
            echo "Full stack (Docker Compose):"
            echo "  cp .env.example infra/.env && \$EDITOR infra/.env"
            echo "  cd infra && docker compose up -d"
          '';
        };
      }
    )) (import ./infra/nixos { inherit nixpkgs-server disko; });
}
