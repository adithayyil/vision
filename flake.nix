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

            # `deploy-fonts`: Areal (gitignored fonts/) + fonts-host/_worker.js to the
            # vision-fonts Pages project, which serves them only to vision's origins.
            (writeShellScriptBin "deploy-fonts" ''
              set -euo pipefail
              ls fonts/*.woff2 >/dev/null 2>&1 || { echo "no fonts/*.woff2 here (see js/config.js)"; exit 1; }
              out="$(mktemp -d)"
              trap 'rm -rf "$out"' EXIT
              cp fonts/*.woff2 fonts-host/_worker.js "$out"/
              exec ${wrangler}/bin/wrangler pages deploy "$out" \
                --project-name "''${FONTS_PROJECT:-vision-fonts}" --branch main --commit-dirty=true "$@"
            '')
          ];
        };
      });

      formatter = forAllSystems (pkgs: pkgs.nixfmt);
    };
}
