const IMAGE_URL = "https://upload.wikimedia.org/wikipedia/commons/b/b3/San_Nicolas_-_Plaza_Mitre.jpg";

export default async function handler(_req, res) {
  try {
    const response = await fetch(IMAGE_URL, {
      headers: { "User-Agent": "MercadoNicoleno/1.0 (social preview image proxy)" }
    });

    if (!response.ok) {
      res.status(502).send("No se pudo recuperar la fotografía original.");
      return;
    }

    const image = Buffer.from(await response.arrayBuffer());
    res.setHeader("Content-Type", "image/jpeg");
    res.setHeader("Content-Length", String(image.length));
    res.setHeader("Cache-Control", "public, s-maxage=86400, stale-while-revalidate=604800");
    res.status(200).send(image);
  } catch (_error) {
    res.status(502).send("No se pudo recuperar la fotografía original.");
  }
}
