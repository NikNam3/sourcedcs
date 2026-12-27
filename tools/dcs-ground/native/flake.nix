{
  description = "source_ground.dll: the Windows compiler, and Lua for the tests";
  # the same nixpkgs as the repository's flake.lock
  inputs.nixpkgs.url = "github:NixOS/nixpkgs/6c9a78c09ff4d6c21d0319114873508a6ec01655";
  outputs = { nixpkgs, ... }:
    let
      pkgs = nixpkgs.legacyPackages.x86_64-linux;
      win = pkgs.pkgsCross.mingwW64;
    in {
      devShells.x86_64-linux.default = pkgs.mkShellNoCC {
        packages = [ win.stdenv.cc pkgs.lua5_1 ];
        MCF = "${win.windows.mcfgthreads}/lib";
      };
    };
}
