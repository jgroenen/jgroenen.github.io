# Maakt een detailpagina voor elk live item in _data: projecten.yml, communities.csv
# en tools.csv. De pagina bevat alleen wat de social preview nodig heeft; de rest
# lezen _layouts/project.html en _layouts/resource.html uit de data. Draai dit na een
# nieuw of gewijzigd item. Tekst onder de front matter blijft staan.
#
# Gebruik: ruby scripts/detailpaginas.rb
require "csv"
require "yaml"
require "json"
require "fileutils"

ROOT = File.expand_path("..", __dir__)

def slugify(tekst)
  tekst.unicode_normalize(:nfkd).encode("ASCII", undef: :replace, replace: "").downcase.gsub(/[^a-z0-9]+/, "-").gsub(/\A-|-\z/, "")
end

def schrijf(collectie, slug, item, velden, teaser)
  velden = { "title" => item["titel"], "teaser" => teaser }.merge(velden)
  # Social media tonen geen svg
  velden["social_image"] = item["org_logo"] if item["org_logo"].to_s.match?(/\.(png|jpe?g)\z/)

  map = File.join(ROOT, "_#{collectie}")
  FileUtils.mkdir_p(map)
  bestand = File.join(map, "#{slug}.md")
  inhoud = File.exist?(bestand) ? File.read(bestand, encoding: "UTF-8").sub(/\A---\n.*?\n---\n/m, "") : ""
  kop = velden.map { |k, v| "#{k}: #{v.to_s.to_json}" }.join("\n")
  File.write(bestand, "---\n#{kop}\n---\n#{inhoud}")
end

YAML.load_file(File.join(ROOT, "_data/projecten.yml")).each do |p|
  next unless p["publicatie_status"] == "live"
  abort "Geen slug bij #{p["titel"]}" unless p["slug"]

  teaser = [p["rol"], p["org_naam"]].compact.join(" · ")
  tekst = p["omschrijving"].to_s
  teaser = "#{teaser}. #{tekst}" unless tekst.empty? || tekst.include?("nog niet goed omschreven")
  schrijf("projecten", p["slug"], p, { "project" => p["slug"] }, teaser)
end

%w[communities tools].each do |soort|
  CSV.read(File.join(ROOT, "_data/#{soort}.csv"), headers: true, encoding: "UTF-8").each do |r|
    next unless r["publicatie_status"] == "live"

    schrijf(soort, slugify(r["titel"]), r, {}, r["omschrijving"])
  end
end
