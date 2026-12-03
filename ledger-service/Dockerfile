FROM node:24

WORKDIR /usr/app

RUN curl -fsSL grft.dev/get/gg | sh && dpkg -i gg.deb && rm gg.deb

COPY . /usr/app/

EXPOSE 80 81

CMD ["gg", "./package.json"]
