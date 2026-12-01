# ADR-0014: Työraportit omana moduulina desktopissa

## Tila

Hyväksytty suunnittelupäätös. Moduulin omistajuus hyväksyttiin
16.11.2026. Kirjattu ADR:ksi 24.11.2026.

## Päätös

Työraportit (`workReports`) on EKYn modulaarisen monoliitin oma
liiketoimintamoduuli. Se omistaa desktopissa raportin vastaanoton, alkuperäisen
raportin katselun ja toimiston paikallisen käsittelyn. Paikalliset
käyttötapaukset kuuluvat backendin moduuliin. Käyttöliittymä kutsuu niitä
EKYn paikallisen rajapinnan kautta. Pilvihaku ja SQLite-tallennus kulkevat
moduulin sovittimien kautta.

## Perustelut

Raportilla on oma elinkaarensa. Toimisto voi vastaanottaa, korjata ja
merkitä raportin käsitellyksi, vaikka siitä ei koskaan tehtäisi laskua.
Erillinen moduuli säilyttää työntekijän lähettämän alkuperäisen ja antaa
toimistolle mahdollisuuden käsitellä raporttia myös ilman verkkoyhteyttä.
Tuleva laskutus voi käyttää tarkistettuja työtunteja ja tarvikkeita
lähtöaineistona. Hinnat, verot ja laskun muodostus kuuluvat laskutukselle.

## Seuraukset

Vastaanotto tallentaa alkuperäisen versionoituna JSONina vahvistettuun
pilviyritykseen sidotun aktiivisen työtilan SQLite-kantaan. Toimiston
sisältökorjaus tallentuu erilliseen työversioon. Toimiston lisätiedot ja
käsittelytila voi tallentaa erikseen. Saman raportin uudelleenhaku
säilyttää alkuperäisen ja tehdyt paikalliset muutokset.

Pysyvä `reportId` toimii lähdeviitteenä, jos raportista myöhemmin
muodostetaan lasku. Invoicing saa lähtötiedot Work Reportsin julkisen
sopimuksen kautta ja omistaa muodostamansa laskun tiedot.

Päätös soveltaa [modulaarisen monoliitin periaatetta](ADR-0001-modular-monolith-first.md)
ja [EKYn moduulirakennetta](ADR-0002-module-structure.md).
[Moduulin vastuukuvaus](../modules/work-reports.md) määrittelee sen tiedot
ja yhteydet muihin moduuleihin. [Paikallinen tietomalli](../architecture/work-reports/local-data-and-module.md)
kuvaa tallennusrakenteen ja [vastaanoton sopimus](../architecture/work-reports/reception.md)
uudelleenhaun ja ristiriitojen käsittelyn.
