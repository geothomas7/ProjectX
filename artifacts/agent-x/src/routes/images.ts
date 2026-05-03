import { Router, type IRouter } from "express";

const router: IRouter = Router();

/**
 * Image generation is intentionally NOT implemented in Agent X today —
 * OpenRouter's AI Integrations proxy doesn't support image generation,
 * and we don't want to ship raw provider keys through the gateway. The
 * existing image route in api-server keeps using its own OpenAI integration.
 */
router.post("/v1/images/generate", (_req, res) => {
  res.status(501).json({
    error: "not_implemented",
    message:
      "Image generation is not implemented in Agent X. Routing rule for " +
      "image.generate resolves to provider=not-implemented; use the api-server " +
      "/api/images endpoint until an image-capable provider is registered.",
  });
});

export default router;
