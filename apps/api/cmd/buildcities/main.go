// Command buildcities makes internal/geo/cities.tsv.gz, the list the city
// suggestions come from, out of the GeoNames dumps (geonames.org, CC BY 4.0):
// every city of 15 000 people or more with its English and Russian name.
//
//	go run ./cmd/buildcities            # downloads the dumps (about 210 MB) into the temp dir
//	go run ./cmd/buildcities -dir path  # uses cities15000.zip and alternateNamesV2.zip from there
package main

import (
	"archive/zip"
	"bufio"
	"compress/gzip"
	"flag"
	"fmt"
	"io"
	"log"
	"net/http"
	"os"
	"path/filepath"
	"sort"
	"strconv"
	"strings"
)

const source = "https://download.geonames.org/export/dump/"

type city struct {
	id, name, ascii, ru, country string
	population                   int
	ruRank                       int
}

func main() {
	dir := flag.String("dir", filepath.Join(os.TempDir(), "geonames"), "where the GeoNames zips are, or go")
	out := flag.String("out", "internal/geo/cities.tsv.gz", "the file to write")
	flag.Parse()
	if err := os.MkdirAll(*dir, 0o755); err != nil {
		log.Fatal(err)
	}

	cities := map[string]*city{}
	// geonameid, name, asciiname, alternatenames, lat, lng, class, code, country, cc2, admin1-4, population, ...
	readZip(fetch(*dir, "cities15000.zip"), "cities15000.txt", func(f []string) {
		if len(f) < 15 {
			return
		}
		population, _ := strconv.Atoi(f[14])
		cities[f[0]] = &city{id: f[0], name: f[1], ascii: f[2], country: f[8], population: population}
	})
	// alternateNameId, geonameid, isolanguage, name, isPreferred, isShort, isColloquial, isHistoric, from, to
	readZip(fetch(*dir, "alternateNamesV2.zip"), "alternateNamesV2.txt", func(f []string) {
		if len(f) < 8 || f[2] != "ru" {
			return
		}
		c := cities[f[1]]
		if c == nil || f[6] == "1" || f[7] == "1" || !cyrillic(f[3]) {
			return
		}
		// A preferred name wins, then a full one over a short one, then the first listed
		rank := 1
		if f[4] == "1" {
			rank = 3
		} else if f[5] != "1" {
			rank = 2
		}
		if rank > c.ruRank {
			c.ru, c.ruRank = f[3], rank
		}
	})

	list := make([]*city, 0, len(cities))
	for _, c := range cities {
		list = append(list, c)
	}
	sort.Slice(list, func(a, b int) bool {
		if list[a].population != list[b].population {
			return list[a].population > list[b].population
		}
		return list[a].id < list[b].id
	})

	file, err := os.Create(*out)
	if err != nil {
		log.Fatal(err)
	}
	zw, _ := gzip.NewWriterLevel(file, gzip.BestCompression)
	w := bufio.NewWriter(zw)
	withRu := 0
	for _, c := range list {
		ascii := c.ascii
		if ascii == c.name {
			ascii = ""
		}
		if c.ru != "" {
			withRu++
		}
		fmt.Fprintf(w, "%s\t%s\t%s\t%s\t%d\n", c.name, c.ru, ascii, c.country, c.population)
	}
	if err := w.Flush(); err != nil {
		log.Fatal(err)
	}
	if err := zw.Close(); err != nil {
		log.Fatal(err)
	}
	if err := file.Close(); err != nil {
		log.Fatal(err)
	}
	info, _ := os.Stat(*out)
	fmt.Printf("%d cities, %d with a Russian name, %d KB → %s\n", len(list), withRu, info.Size()/1024, *out)
}

func cyrillic(s string) bool {
	for _, r := range s {
		if r >= 'А' && r <= 'я' || r == 'ё' || r == 'Ё' {
			return true
		}
	}
	return false
}

// fetch returns the path of a dump, downloading it when it is not there yet.
func fetch(dir, name string) string {
	path := filepath.Join(dir, name)
	if _, err := os.Stat(path); err == nil {
		return path
	}
	fmt.Println("downloading", name)
	res, err := http.Get(source + name)
	if err != nil {
		log.Fatal(err)
	}
	defer res.Body.Close()
	if res.StatusCode != http.StatusOK {
		log.Fatalf("%s: %s", name, res.Status)
	}
	file, err := os.Create(path + ".part")
	if err != nil {
		log.Fatal(err)
	}
	if _, err := io.Copy(file, res.Body); err != nil {
		log.Fatal(err)
	}
	file.Close()
	if err := os.Rename(path+".part", path); err != nil {
		log.Fatal(err)
	}
	return path
}

// readZip calls row for every tab-separated line of one file in a zip.
func readZip(path, member string, row func(fields []string)) {
	archive, err := zip.OpenReader(path)
	if err != nil {
		log.Fatal(err)
	}
	defer archive.Close()
	for _, f := range archive.File {
		if f.Name != member {
			continue
		}
		r, err := f.Open()
		if err != nil {
			log.Fatal(err)
		}
		defer r.Close()
		lines := bufio.NewScanner(r)
		lines.Buffer(make([]byte, 1<<20), 1<<24)
		for lines.Scan() {
			row(strings.Split(lines.Text(), "\t"))
		}
		if err := lines.Err(); err != nil {
			log.Fatal(err)
		}
		return
	}
	log.Fatalf("%s: no %s inside", path, member)
}
