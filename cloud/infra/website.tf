variable "site_dns_records" {
  type    = map(object({ type = string, content = string, proxied = bool, ttl = number }))
  default = {}
}

variable "site_custom_domains" {
  type    = map(string)
  default = {}
}

resource "cloudflare_workers_custom_domain" "site" {
  for_each   = var.site_custom_domains
  account_id = var.account_id
  zone_id    = var.zone_id
  hostname   = each.key
  service    = each.value
  lifecycle { prevent_destroy = true }
}

resource "cloudflare_pages_domain" "site" {
  account_id   = var.account_id
  project_name = cloudflare_pages_project.site.name
  name         = var.domain
}

resource "cloudflare_dns_record" "site" {
  for_each   = setsubtract(toset([var.domain, "*.${var.domain}"]), toset(keys(var.site_custom_domains)))
  zone_id    = var.zone_id
  name       = each.value
  type       = try(var.site_dns_records[each.value].type, "CNAME")
  content    = try(var.site_dns_records[each.value].content, cloudflare_pages_project.site.subdomain)
  proxied    = try(var.site_dns_records[each.value].proxied, true)
  ttl        = try(var.site_dns_records[each.value].ttl, 1)
  depends_on = [cloudflare_pages_domain.site]
}
