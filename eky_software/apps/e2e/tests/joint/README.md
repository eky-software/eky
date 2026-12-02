# WR-01: paikallinen Android–Electron-yhteiskoe

Aja tämä vain sovitussa paikallisessa demovuorossa. Androidin ja releen
omistajat käyttävät samaa `demo-eky-work-reports`-emulaattoriajoa. Desktop
ei käynnistä, sammuta eikä tyhjennä emulaattoria. Windowsin Playwright-
prosessin on tavoitettava saman ajon Functions-reitti omasta loopbackistaan
`127.0.0.1:15001`. Ei välitystä tuotantoon, CI-ajoa tai pakettitestiä.

## Androidin kutsuma sovitin

Koordinoijan `office-entrypoint.mjs` lukee Androidin yhden JSON-syötteen
stdinistä. Se tuo `apps/e2e/scripts/runWorkReportJointOffice.mjs`-moduulin
nimetyn funktion `runWorkReportJointOffice({ handoff, officeToken })`
valmistellulta NTFS-ajokopiolta. Windows-prosessissa vaaditaan
`EKY_E2E=1` eikä CI-tilaa.

- `handoff` sisältää `cloudCompanyId`:n ja täsmälleen kaksi
  `reports`-alkiota. Kummassakin on kokonainen Androidilta lähetetty
  `report` (tunniste `reportId`) ja pysyvän Android-kuitin
  `cloudReceivedAt` (UTC, kuusi desimaalia). Vertailuaineisto ei tule
  toimistolukijan vastauksesta.
- `officeToken` on kyseisen Auth-emulaattorin lyhytikäinen toimistovaltuus.
  Älä kirjoita sitä tiedostoon, ympäristöön, argumentteihin, lokiin tai
  Playwrightille. Funktion omistama Node-prosessi antaa sen vain nimetylle
  loopback-emulaattorilukijalle. Playwright saa tokenittoman vertailuaineiston
  ja erillisen, vain tätä ajoa koskevan paikallisen sivukanavan.

Funktio palauttaa täsmälleen `true` vasta onnistuneen testin, Playwrightin
ja sen Electron-fixturen sulun sekä oman sivukanavan ja temp-ohjaustiedon
siivouksen jälkeen. Virheessä se heittää suljetun vaihesyyn. Älä tulosta
syötettä tai sen sisältöä. Androidin ulompi katto on 180 sekuntia;
sovitin ei rakenna testiversiota tämän ajan sisällä.

## Windows-kutsu

Valmistele ensin katselmoidussa NTFS-ajokopiossa, sovellusjuuresta:

```powershell
pnpm --filter @eky/e2e e2e:electron:prepare
```

Kun Mobile on tallentanut molemmat kuitit, koordinoijan entrypoint kutsuu
sovitinta samassa ajossa. Älä käynnistä toista emulaattoria tai aja
Playwright-konfiguraatiota erikseen: sovitin luo sen ohjaustiedon ja omistaa
prosessin.

Koe vaatii vahvistetun tyhjän A:n. Se hakee koko kahden raportin sivun
kahdesti ilman kursoria: ensin 2 uutta / 0 tunnistettua, sitten 0 uutta /
2 tunnistettua. Muuttunut tai vieras sivu ei kelpaa näytöksi. Uusinnan
jälkeen alkuperäiset, käsittelytilat ja ensituonnin auditit eivät muutu.
Varsinainen Electron-restart vaihtaa session, minkä jälkeen molemmat
alkuperäiset avataan listasta ja ajat tarkistetaan käyttöliittymästä.
Koko alkuperäinen ja vastaanottoajat verrataan erikseen sovelluksen
omalla `eky://`-lukureitillä tuoreella katselukahvalla.
Vertailuliite sisältää vain HTTP-statuksen, JSON-luvun tilan ja kyllä/ei-
tulokset URL:lle, raporttitunnisteelle, sisällölle, ajoille ja koko DTO:lle.
Puuttuva havainto merkitään erikseen. Liitteeseen ei kopioida arvoja,
tunnisteita tai virheen raakatekstiä.
