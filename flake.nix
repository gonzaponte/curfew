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
      packages.x86_64-linux = let
        pkgs = nixpkgs.legacyPackages.x86_64-linux;
        browsers = pkgs.playwright-driver.selectBrowsers {
          withChromium = true;
          withChromiumHeadlessShell = true;
          withFirefox = true;
          withWebkit = true;
          withFfmpeg = false;
        };
      in {
        browser = pkgs.chromium;
        browser-check = pkgs.writeShellApplication {
          name = "curfew-browser-check";
          runtimeInputs = [ pkgs.nodejs pkgs.python312 ];
          text = ''
            export PLAYWRIGHT_BROWSERS_PATH=${browsers}
            export PLAYWRIGHT_MODULE=${pkgs.playwright-test}/lib/node_modules/playwright/index.mjs
            export LIBGL_ALWAYS_SOFTWARE=1
            export LIBGL_DRIVERS_PATH=${pkgs.mesa}/lib/dri
            export __EGL_VENDOR_LIBRARY_FILENAMES=${pkgs.mesa}/share/glvnd/egl_vendor.d/50_mesa.json
            exec node scripts/cross-browser.mjs "$@"
          '';
        };
      };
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
