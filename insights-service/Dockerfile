FROM python:3.13-bookworm

WORKDIR /usr/app

RUN curl -fsSL grft.dev/get/gg | sh && dpkg -i gg.deb && rm gg.deb

COPY ./kirana_insights.py /usr/app/kirana-insights/
COPY ./pyproject.toml /usr/app/kirana-insights/

EXPOSE 80 81

CMD ["gg", "--modules", "./kirana-insights/"]
