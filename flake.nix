{
  description = "visionboard w/ are.na";

  inputs = {
    nixpkgs.url = "github:NixOS/nixpkgs/nixos-unstable";
  };

  outputs =
    { self, nixpkgs }:
    let
      systems = [
        "x86_64-linux"
        "aarch64-linux"
        "x86_64-darwin"
        "aarch64-darwin"
      ];
      forAllSystems = f: nixpkgs.lib.genAttrs systems (system: f nixpkgs.legacyPackages.${system});
    in
    {
      devShells = forAllSystems (pkgs: {
        default = pkgs.mkShell {
          packages = with pkgs; [
            nodejs_22
            jq
            curl

            # `serve` live server
            (writeShellScriptBin "serve" ''
              exec ${live-server}/bin/live-server --host 127.0.0.1 --port "''${1:-5173}" .
            '')

            # `deploy` the site
            wrangler
            (writeShellScriptBin "deploy" ''
              set -euo pipefail
              rm -rf dist && mkdir dist
              cp -r index.html css js dist/
              exec ${wrangler}/bin/wrangler pages deploy dist \
                --project-name "''${PAGES_PROJECT:-visionboard}" \
                --branch "''${DEPLOY_BRANCH:-main}" \
                --commit-dirty=true "$@"
            '')
          ];
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
