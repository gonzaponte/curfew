{
  description = "CURFEW scientific Python development environment";

  inputs.nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";

  outputs =
    { nixpkgs, ... }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
    in
    {
      packages.x86_64-linux.browser = nixpkgs.legacyPackages.x86_64-linux.chromium;
      devShells = nixpkgs.lib.genAttrs systems (
        system:
        let
          pkgs = import nixpkgs { inherit system; };
          python = pkgs.python312.withPackages (ps: with ps; [
            numpy
            scipy
            pandas
            pytest
            build
            setuptools
            wheel
          ]);
        in
        {
          default = pkgs.mkShell {
            packages = [
              python
              pkgs.prettier
              pkgs.ruff
              pkgs.just
              pkgs.git
              pkgs.nodejs
            ];
          };
        }
      );
    };
}
